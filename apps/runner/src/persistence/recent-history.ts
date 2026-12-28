import type { DatabaseSync } from "node:sqlite";
import {
  integer,
  isRecord,
  optionalText,
  text,
  type SqlRow,
} from "./sqlite-values.js";
import type { RecentHistory } from "./store-port.js";

const maxRounds = 8;
const maxRows = 512;
const maxBytes = 12 * 1024;

function message(row: SqlRow, field: "text" | "delta"): string {
  const data: unknown = JSON.parse(text(row, "payload_json"));
  if (
    !isRecord(data) ||
    typeof data[field] !== "string" ||
    (field === "text" && data.role !== "user")
  )
    throw new Error("persistence_invalid_message");
  return data[field];
}

export function readRecentHistory(
  db: DatabaseSync,
  sessionId: string,
  threadId: string,
): RecentHistory {
  const latest = db
    .prepare(
      `SELECT seq FROM event WHERE session_id = ? AND thread_id = ?
    AND type IN ('message.created','message.delta')
    AND (type != 'message.delta' OR json_extract(payload_json,'$.publicProgress') IS NOT 1)
    ORDER BY seq DESC LIMIT 1`,
    )
    .get(sessionId, threadId);
  if (!latest) return { rounds: [], throughSeq: 0, truncated: false };
  const throughSeq = integer(latest, "seq");
  const anchors = db
    .prepare(
      `SELECT seq FROM event WHERE session_id = ? AND thread_id = ?
    AND type = 'message.created' AND seq <= ? ORDER BY seq DESC LIMIT ?`,
    )
    .all(sessionId, threadId, throughSeq, maxRounds + 1);
  if (!anchors.length) throw new Error("persistence_invalid_message");
  const events =
    db.prepare(`SELECT type, turn_id, item_id, payload_json FROM event
    WHERE session_id = ? AND thread_id = ? AND seq BETWEEN ? AND ?
    AND type IN ('message.created','turn.started','message.delta')
    AND (type != 'message.delta' OR json_extract(payload_json,'$.publicProgress') IS NOT 1)
    ORDER BY seq LIMIT ?`);
  let end = throughSeq;
  let remaining = maxRows;
  let bytes = maxBytes;
  let truncated = anchors.length > maxRounds;
  const rounds: RecentHistory["rounds"] = [];
  for (const anchor of anchors.slice(0, maxRounds)) {
    if (bytes <= 0 || remaining <= 0) {
      truncated = true;
      break;
    }
    const start = integer(anchor, "seq");
    let turnId: string | undefined;
    let question = "";
    const answers = new Map<string | undefined, string>();
    let outputBytes = 0;
    for (const row of events.iterate(
      sessionId,
      threadId,
      start,
      end,
      remaining + 1,
    )) {
      if (remaining-- <= 0 || outputBytes >= bytes) {
        truncated = true;
        break;
      }
      if (row.type === "message.created") question = message(row, "text");
      else if (row.type === "turn.started") {
        if (turnId) throw new Error("persistence_invalid_message");
        turnId = text(row, "turn_id");
      } else {
        if (!turnId || turnId !== row.turn_id)
          throw new Error("persistence_invalid_message");
        const item = optionalText(row, "item_id");
        const delta = message(row, "delta");
        if (delta) answers.set(item, (answers.get(item) ?? "") + delta);
        outputBytes += Buffer.byteLength(delta);
      }
    }
    if (!question.trim()) throw new Error("persistence_invalid_message");
    rounds.unshift({ question, answers: [...answers.values()] });
    bytes -= Buffer.byteLength(question) + outputBytes;
    end = start - 1;
  }
  return { rounds, throughSeq, truncated };
}
