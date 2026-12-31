import type { DatabaseSync } from "node:sqlite";
import type { PublicHistoryWindow } from "./store-port.js";
import { integer } from "./sqlite-values.js";
import { decodeEventRow } from "./event-row.js";

const maxAnchors = 9;
const maxDeltas = 512;
const maxStates = 64;
const columns =
  "event_id, seq, type, session_id, thread_id, turn_id, item_id, payload_json, occurred_at";
const states =
  "type IN ('message.created','history.imported','history.forked','turn.started','turn.completed','turn.failed','turn.interrupted')";
const workflows =
  "type IN ('workflow.graph','workflow.unavailable') OR (type='run.fact' AND json_extract(payload_json,'$.stepId') IS NULL AND json_extract(payload_json,'$.state') IN ('completed','failed','cancelled','interrupted'))";

export function readPublicHistoryWindow(
  db: DatabaseSync,
  sessionId: string,
  threadId: string,
  includeWorkflows = false,
): PublicHistoryWindow {
  const selectedStates = includeWorkflows
    ? `(${states} OR ${workflows})`
    : states;
  const stream = db
    .prepare(
      "SELECT COUNT(*) AS count, MIN(seq) AS first, MAX(seq) AS last FROM event WHERE stream_key='runner'",
    )
    .get();
  if (
    !stream ||
    (stream.count !== 0 && stream.first !== 1) ||
    stream.count !== (stream.last ?? 0)
  )
    throw new Error("event_replay_incomplete");
  if (
    db
      .prepare(
        "SELECT 1 FROM event WHERE session_id=? AND (thread_id IS NULL OR thread_id!=?) LIMIT 1",
      )
      .get(sessionId, threadId)
  )
    throw new Error("session_scope_mismatch");
  const latest = db
    .prepare("SELECT MAX(seq) AS last FROM event WHERE session_id=?")
    .get(sessionId);
  const throughSeq = latest?.last === null ? 0 : integer(latest!, "last");
  const anchors = db
    .prepare(
      "SELECT seq FROM event WHERE session_id=? AND seq<=? AND type IN ('message.created','history.imported','history.forked') ORDER BY seq DESC LIMIT ?",
    )
    .all(sessionId, throughSeq, maxAnchors + 1);
  const window: PublicHistoryWindow = {
    events: [],
    throughSeq,
    truncated: anchors.length > maxAnchors,
  };
  const retained = anchors.slice(0, maxAnchors).reverse();
  window.events = (function* () {
    let previous = 0;
    for (let i = 0; i < retained.length; i++) {
      const start = integer(retained[i]!, "seq");
      const end = retained[i + 1]
        ? integer(retained[i + 1]!, "seq") - 1
        : throughSeq;
      const deltas = db
        .prepare(
          "SELECT seq FROM event WHERE session_id=? AND seq BETWEEN ? AND ? AND type='message.delta' AND json_extract(payload_json,'$.publicProgress') IS NOT 1 ORDER BY seq LIMIT ?",
        )
        .all(sessionId, start, end, maxDeltas + 1);
      const statesCount = db
        .prepare(
          `SELECT seq FROM event WHERE session_id=? AND seq BETWEEN ? AND ? AND ${selectedStates} LIMIT ?`,
        )
        .all(sessionId, start, end, maxStates + 1);
      if (statesCount.length > maxStates)
        throw new Error("event_replay_incomplete");
      window.truncated ||= deltas.length > maxDeltas;
      const deltaEnd = deltas.length
        ? integer(deltas[Math.min(deltas.length, maxDeltas) - 1]!, "seq")
        : start;
      const rows = db.prepare(
        `SELECT ${columns} FROM event WHERE session_id=? AND seq BETWEEN ? AND ? AND (${selectedStates} OR (type='message.delta' AND json_extract(payload_json,'$.publicProgress') IS NOT 1 AND seq<=?)) ORDER BY seq`,
      );
      for (const row of rows.iterate(sessionId, start, end, deltaEnd)) {
        const event = decodeEventRow(row, previous);
        previous = event.seq;
        yield event;
      }
    }
  })();
  return window;
}
