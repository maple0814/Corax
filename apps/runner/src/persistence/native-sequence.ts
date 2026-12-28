import type { DatabaseSync } from "node:sqlite";
import type { AgentBinding, CoraxEvent } from "@corax/protocol";
import type {
  NativeRound,
  NativeSequence,
  NativePublicReceipt,
} from "../domain/native-sequence.js";
import { integer, text } from "./sqlite-values.js";

const receiptPrefix = (generation: number) => `public:v1:${generation}:`;

export function recordPublicReceipt(
  db: DatabaseSync,
  binding: AgentBinding | undefined,
  event: CoraxEvent,
  receipt: NativePublicReceipt,
) {
  if (
    !db.isTransaction ||
    !binding ||
    binding.persistence !== "persistent" ||
    binding.state !== "active" ||
    binding.conversationId !== event.sessionId ||
    event.type !== "turn.completed" ||
    event.payload.status !== "completed" ||
    event.payload.main !== "codex" ||
    event.payload.nativeMode !== undefined ||
    !event.turnId ||
    event.turnId !== binding.head ||
    receipt.nativeId !== binding.nativeId ||
    !/^[a-f0-9]{64}$/.test(receipt.digest)
  )
    throw new Error("binding_invalid");
  const result = db
    .prepare(
      `INSERT INTO turn_receipt (conversation_id,message_id,fingerprint,turn_id)
    VALUES (?,?,?,?)`,
    )
    .run(
      event.sessionId,
      receiptPrefix(binding.generation) + event.turnId,
      receipt.digest,
      event.turnId,
    );
  if (result.changes !== 1) throw new Error("binding_changed");
}

// Only one chat turn can be live on a thread. Stream the relevant events in
// order, retaining at most one round. Never infer a status from the turn table:
// recovery marks unfinished turns interrupted even without a provider reply.
function* rounds(
  db: DatabaseSync,
  binding: AgentBinding,
  from: number,
  through: number,
): Generator<NativeRound> {
  const rows = db.prepare(`SELECT type, e.turn_id AS turn_id,
      r.fingerprint AS fingerprint, r.turn_id AS receipt_turn,
      json_extract(payload_json,'$.nativeTurn') AS native_turn,
      json_extract(payload_json,'$.status') AS status
    FROM event e LEFT JOIN turn_receipt r ON e.type='turn.completed'
      AND r.conversation_id=e.session_id AND r.message_id=(? || e.turn_id)
    WHERE session_id=? AND seq>? AND seq<=? AND (
      (type='turn.started' AND json_extract(payload_json,'$.source')='native'
        AND json_extract(payload_json,'$.nativeThread')=?) OR
      (type='run.fact' AND json_extract(payload_json,'$.state')='bound'
        AND json_extract(payload_json,'$.nativeThread')=?) OR
      type IN ('turn.completed','turn.interrupted','turn.failed')) ORDER BY seq`);
  const { conversationId, nativeId } = binding;
  let pending: NativeRound | undefined;
  for (const row of rows.iterate(
    receiptPrefix(binding.generation),
    conversationId,
    from,
    through,
    nativeId,
    nativeId,
  )) {
    if (row.type === "turn.started" || row.type === "run.fact") {
      if (pending) yield pending;
      if (row.type === "run.fact") {
        yield { id: text(row, "native_turn") };
        pending = undefined;
      } else pending = { id: text(row, "turn_id") };
    } else if (pending && row.turn_id === pending.id) {
      const { status } = row;
      if (row.fingerprint !== null) {
        const digest = text(row, "fingerprint");
        if (
          status !== "completed" ||
          row.receipt_turn !== pending.id ||
          !/^[a-f0-9]{64}$/.test(digest)
        )
          throw new Error("binding_invalid");
        pending.publicDigest = digest;
      }
      if (
        status === "completed" ||
        status === "failed" ||
        status === "interrupted"
      )
        pending.status = status;
      yield pending;
      pending = undefined;
    }
  }
  if (pending) yield pending;
}

export function readNativeSequence(
  db: DatabaseSync,
  binding: AgentBinding,
): NativeSequence {
  const { conversationId } = binding;
  const boundary = db
    .prepare(
      `SELECT seq, type, json_extract(payload_json,'$.head') AS head
    FROM event WHERE session_id=? AND (type='history.imported' OR
      (type='session.status' AND json_extract(payload_json,'$.reason')='history_rebuilt'))
    ORDER BY seq DESC LIMIT 1`,
    )
    .get(conversationId);
  const last = db
    .prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM event WHERE session_id=?")
    .get(conversationId);
  if (!last) throw new Error("binding_invalid");
  return {
    after:
      boundary?.type === "history.imported"
        ? text(boundary, "head")
        : undefined,
    rounds: rounds(
      db,
      binding,
      boundary ? integer(boundary, "seq") : 0,
      integer(last, "seq"),
    ),
  };
}
