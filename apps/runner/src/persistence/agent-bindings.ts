import { rebuildDigest } from "../context/rebuild-digest.js";
import type { DatabaseSync } from "node:sqlite";
import {
  isAgentBinding,
  isStartOutcome,
  isRebuiltHistory,
  record,
  type AgentBinding,
  type BindingState,
} from "@corax/protocol";
import { integer, optionalText, text } from "./sqlite-values.js";
import { readNativeSequence } from "./native-sequence.js";

export function migrateBindings(db: DatabaseSync): void {
  db.exec(`CREATE TABLE agent_binding (
    conversation_id TEXT NOT NULL REFERENCES conversation(conversation_id),
    generation INTEGER NOT NULL CHECK (generation>0),
    workspace_id TEXT NOT NULL REFERENCES workspace(workspace_id),
    instance_id TEXT NOT NULL,
    native_id TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('unbound','active','detached','resuming','busy','invalid','unknown')),
    persistence TEXT NOT NULL CHECK (persistence IN ('legacy','temporary','persistent')),
    head TEXT,
    PRIMARY KEY (conversation_id,generation),
    UNIQUE (workspace_id,instance_id,native_id)
  );
  INSERT INTO agent_binding SELECT conversation_id,1,workspace_identity,'codex:legacy',codex_thread_id,'invalid','legacy',NULL FROM thread;
  CREATE TABLE turn_receipt (
    conversation_id TEXT NOT NULL REFERENCES conversation(conversation_id),
    message_id TEXT NOT NULL, fingerprint TEXT NOT NULL, turn_id TEXT,
    PRIMARY KEY (conversation_id,message_id)
  );`);
}
export class AgentBindings {
  constructor(private readonly db: DatabaseSync) {}
  nativeSequence(binding: AgentBinding) {
    return readNativeSequence(this.db, binding);
  }
  importAnchor(binding: AgentBinding) {
    const row = this.db
      .prepare(
        "SELECT turn_id,fingerprint FROM turn_receipt WHERE conversation_id=? AND message_id=?",
      )
      .get(binding.conversationId, `import:v1:${binding.generation}`);
    if (!row) return;
    const head = text(row, "turn_id");
    const digest = text(row, "fingerprint");
    if (
      !binding.head ||
      !/^[A-Za-z0-9_.:-]{1,128}$/.test(head) ||
      !/^[a-f0-9]{64}$/.test(digest)
    )
      throw new Error("binding_invalid");
    return { head, digest };
  }
  recordImport(session: string, head: unknown, digest: string) {
    const binding = this.latest(session);
    if (
      !this.db.isTransaction ||
      !binding ||
      binding.head !== head ||
      !binding.head ||
      binding.persistence !== "persistent" ||
      !/^[a-f0-9]{64}$/.test(digest)
    )
      throw new Error("binding_invalid");
    const change = this.db
      .prepare(
        `INSERT INTO turn_receipt (conversation_id,message_id,fingerprint,turn_id) VALUES (?,?,?,?)
       ON CONFLICT(conversation_id,message_id) DO UPDATE SET fingerprint=excluded.fingerprint,turn_id=excluded.turn_id`,
      )
      .run(session, `import:v1:${binding.generation}`, digest, binding.head);
    if (change.changes !== 1) throw new Error("binding_changed");
  }
  hasPlanHead(binding: AgentBinding): boolean {
    if (!binding.head) return false;
    return !!this.db
      .prepare(
        `SELECT 1 FROM event WHERE session_id=? AND turn_id=?
      AND type='turn.started' AND json_extract(payload_json,'$.source')='native'
      AND json_extract(payload_json,'$.main')='codex'
      AND json_extract(payload_json,'$.nativeThread')=?
      AND json_extract(payload_json,'$.nativeMode')='plan' LIMIT 1`,
      )
      .get(binding.conversationId, binding.head, binding.nativeId);
  }
  lastMain(id: string) {
    const row = this.db
      .prepare(
        `SELECT json_extract(payload_json,'$.main') AS main FROM event
         WHERE session_id=? AND (type='turn.completed' OR
           (type='session.status' AND json_extract(payload_json,'$.reason')='history_rebuilt'))
         ORDER BY seq DESC LIMIT 1`,
      )
      .get(id);
    return row ? (optionalText(row, "main") ?? "codex") : undefined;
  }
  rebuild(id: string, generation: number) {
    const row = this.db
      .prepare(
        `SELECT payload_json FROM event WHERE session_id=? AND type='session.status' AND json_extract(payload_json,'$.reason')='history_rebuilt' AND json_extract(payload_json,'$.generation')=? ORDER BY seq DESC LIMIT 1`,
      )
      .get(id, generation);
    if (!row) return;
    const value: unknown = JSON.parse(text(row, "payload_json"));
    return record(value) ? value : undefined;
  }
  find(instance: string, native: string): string | undefined {
    const row = this.db
      .prepare(
        "SELECT conversation_id FROM agent_binding WHERE instance_id=? AND native_id=?",
      )
      .get(instance, native);
    return row ? text(row, "conversation_id") : undefined;
  }
  // A committed rebuild advances the generation in the same transaction.
  hasRebuildIntent(binding: AgentBinding): boolean {
    return !!this.db
      .prepare(
        "SELECT 1 FROM turn_receipt WHERE conversation_id=? AND message_id=?",
      )
      .get(binding.conversationId, `rebuild:${binding.generation}`);
  }
  receipt(session: string, id: string, fingerprint: string) {
    const row = this.db
      .prepare(
        "SELECT fingerprint,turn_id FROM turn_receipt WHERE conversation_id=? AND message_id=?",
      )
      .get(session, id);
    if (!row) return;
    if (row.fingerprint !== fingerprint)
      return { error: "request_id_conflict" };
    const turnId = optionalText(row, "turn_id");
    if (turnId) return { turnId };
    if (id.startsWith("send:")) {
      const rejection = this.db
        .prepare(
          `SELECT payload_json FROM event WHERE session_id=? AND type='session.status' AND json_extract(payload_json,'$.reason')='turn_rejected' AND json_extract(payload_json,'$.messageId')=? ORDER BY seq DESC LIMIT 1`,
        )
        .get(session, id.slice(5));
      if (rejection) {
        const outcome: unknown = JSON.parse(text(rejection, "payload_json"));
        if (isStartOutcome(outcome) && outcome.reason === "turn_rejected")
          return { error: outcome.code };
      }
    }
    return { error: "turn_state_unknown" };
  }
  reserve(session: string, id: string, fingerprint: string) {
    this.db
      .prepare("INSERT INTO turn_receipt VALUES (?,?,?,NULL)")
      .run(session, id, fingerprint);
  }
  settle(session: string, id: string, turnId: string) {
    const result = this.db
      .prepare(
        "UPDATE turn_receipt SET turn_id=? WHERE conversation_id=? AND message_id=? AND turn_id IS NULL",
      )
      .run(turnId, session, id);
    if (result.changes !== 1) throw new Error("binding_changed");
  }
  rejectCarrier(session: string, generation: number, fingerprint: string) {
    const result = this.db
      .prepare(
        `DELETE FROM turn_receipt WHERE conversation_id=? AND message_id=? AND fingerprint=? AND turn_id IS NULL AND ?=(SELECT COALESCE(MAX(generation),0)+1 FROM agent_binding WHERE conversation_id=?)`,
      )
      .run(session, `carrier:${generation}`, fingerprint, generation, session);
    if (result.changes !== 1) throw new Error("binding_changed");
  }
  commitCarrier(binding: AgentBinding, fingerprint: string) {
    this.db.exec("BEGIN IMMEDIATE;");
    try {
      const key = `carrier:${binding.generation}`;
      if (
        binding.persistence !== "persistent" ||
        this.receipt(binding.conversationId, key, fingerprint)?.error !==
          "turn_state_unknown"
      )
        throw new Error("binding_changed");
      this.add(binding);
      this.settle(binding.conversationId, key, binding.nativeId);
      this.db.exec("COMMIT;");
    } catch (error) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK;");
      throw error;
    }
  }
  hasTurn(turnId: string, session?: string, nativeThread?: string): boolean {
    if (this.db.prepare("SELECT 1 FROM turn WHERE turn_id=?").get(turnId))
      return true;
    if (!session || !nativeThread) return false;
    // Workflow turns are not chat turns. Their committed bindings survive restart.
    return !!this.db
      .prepare(
        `SELECT 1 FROM event WHERE session_id=? AND type='run.fact'
        AND json_extract(payload_json,'$.state')='bound'
        AND json_extract(payload_json,'$.nativeThread')=?
        AND json_extract(payload_json,'$.nativeTurn')=? LIMIT 1`,
      )
      .get(session, nativeThread, turnId);
  }
  confirmSend(session: string, messageId: string, turnId: string) {
    if (!this.db.isTransaction)
      throw new Error("persistence_transaction_required");
    const latest = this.db
      .prepare(
        `SELECT json_extract(payload_json,'$.messageId') AS message FROM event WHERE session_id=? AND type='message.created' ORDER BY seq DESC LIMIT 1`,
      )
      .get(session);
    if (
      latest?.message !== messageId ||
      this.hasTurn(turnId, session, this.latest(session)?.nativeId)
    )
      throw new Error("binding_changed");
    this.settle(session, `send:${messageId}`, turnId);
  }
  releaseRejectedRebuild(
    session: string,
    generation: number,
    fingerprint: string,
  ) {
    const result = this.db
      .prepare(
        `DELETE FROM turn_receipt WHERE conversation_id=? AND message_id=?
      AND fingerprint=? AND turn_id IS NULL AND ?=(SELECT MAX(generation) FROM agent_binding WHERE conversation_id=?)`,
      )
      .run(session, `rebuild:${generation}`, fingerprint, generation, session);
    if (result.changes !== 1) throw new Error("binding_changed");
  }
  commitRebuild(session: string, payload: unknown) {
    if (
      !this.db.isTransaction ||
      !isRebuiltHistory(payload) ||
      !payload.nativeId ||
      !payload.instanceId
    )
      throw new Error("binding_invalid");
    const previous = this.latest(session);
    const owner = this.db
      .prepare(
        `SELECT w.canonical_path FROM conversation c JOIN workspace w USING(workspace_id) WHERE c.conversation_id=?`,
      )
      .get(session);
    const intent = `rebuild:${payload.generation - 1}`;
    if (
      !previous ||
      !owner ||
      rebuildDigest(
        text(owner, "canonical_path"),
        session,
        previous.generation,
        payload.instanceId,
        payload.throughSeq,
        payload.summary,
      ) !== payload.digest ||
      previous.generation + 1 !== payload.generation ||
      previous.nativeId === payload.nativeId ||
      (previous.persistence !== "legacy" &&
        previous.instanceId !== payload.instanceId) ||
      (previous.persistence === "persistent" && previous.state !== "invalid") ||
      this.receipt(session, intent, payload.digest)?.error !==
        "turn_state_unknown"
    )
      throw new Error("binding_changed");
    this.add({
      version: 1,
      conversationId: session,
      generation: payload.generation,
      instanceId: payload.instanceId,
      nativeId: payload.nativeId,
      state: "active",
      persistence: "persistent",
    });
    this.settle(session, intent, payload.nativeId);
  }
  latest(conversationId: string): AgentBinding | undefined {
    const row = this.db
      .prepare(
        `SELECT b.* FROM agent_binding b JOIN conversation c USING(conversation_id,workspace_id)
      JOIN thread t ON t.conversation_id=c.conversation_id AND t.workspace_identity=b.workspace_id
      WHERE b.conversation_id=? ORDER BY generation DESC LIMIT 1`,
      )
      .get(conversationId);
    if (!row) return;
    const binding = {
      version: 1,
      conversationId,
      generation: integer(row, "generation"),
      instanceId: text(row, "instance_id"),
      nativeId: text(row, "native_id"),
      state: text(row, "state"),
      persistence: text(row, "persistence"),
      head: optionalText(row, "head"),
    };
    if (!isAgentBinding(binding)) throw new Error("binding_invalid");
    return binding;
  }
  add(binding: AgentBinding): void {
    if (!isAgentBinding(binding)) throw new Error("binding_invalid");
    const {
      conversationId,
      generation,
      instanceId,
      nativeId,
      state,
      persistence,
      head,
    } = binding;
    const result = this.db
      .prepare(
        `INSERT INTO agent_binding
      SELECT conversation_id,?,workspace_id,?,?,?,?,? FROM conversation WHERE conversation_id=?
      AND ?=(SELECT COALESCE(MAX(generation),0)+1 FROM agent_binding WHERE conversation_id=?)`,
      )
      .run(
        generation,
        instanceId,
        nativeId,
        state,
        persistence,
        head ?? null,
        conversationId,
        generation,
        conversationId,
      );
    if (result.changes !== 1) throw new Error("binding_changed");
  }
  transition(b: AgentBinding, state: BindingState): void {
    if (!isAgentBinding({ ...b, state })) throw new Error("binding_invalid");
    const result = this.db
      .prepare(
        `UPDATE agent_binding SET state=? WHERE conversation_id=? AND generation=? AND instance_id=? AND native_id=? AND state=? AND persistence=? AND head IS ?
      AND generation=(SELECT MAX(generation) FROM agent_binding WHERE conversation_id=?)`,
      )
      .run(
        state,
        b.conversationId,
        b.generation,
        b.instanceId,
        b.nativeId,
        b.state,
        b.persistence,
        b.head ?? null,
        b.conversationId,
      );
    if (result.changes !== 1) throw new Error("binding_changed");
  }
}
