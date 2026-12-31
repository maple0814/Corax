import type { DatabaseSync } from "node:sqlite";
import {
  isImportedHistory,
  isTranscriptPage,
  MAX_TRANSCRIPT_BYTES,
  TRANSCRIPT_PAGE_LIMIT,
  type TranscriptMessage,
  type TranscriptPage,
} from "@corax/protocol";
import { decodeEventRow } from "./event-row.js";
import { integer, type SqlRow } from "./sqlite-values.js";

const eventColumns =
  "event_id, seq, type, session_id, thread_id, turn_id, item_id, payload_json, occurred_at";
const messageTypes = "'message.created','history.imported','history.forked'";
const deltaLimit = 8_192;

function decode(row: SqlRow) {
  return decodeEventRow(row);
}

function imported(row: SqlRow): TranscriptMessage[] {
  const event = decode(row);
  if (
    (event.type !== "history.imported" && event.type !== "history.forked") ||
    !isImportedHistory(event.payload)
  )
    throw new Error("persistence_invalid_transcript_import");
  return event.payload.messages.map(({ role, text: content }, index) => ({
    id: `${event.eventId}:${index}`,
    role,
    text: content,
    firstSeq: event.seq,
    imported: true,
  }));
}

function turnForMessage(
  db: DatabaseSync,
  sessionId: string,
  threadId: string,
  messageId: string,
  messageSeq: number,
) {
  const rows = db
    .prepare(
      `SELECT ${eventColumns} FROM event
       WHERE session_id=? AND thread_id=? AND type='turn.started'
         AND seq>? AND json_extract(payload_json,'$.messageId')=?
       ORDER BY seq LIMIT 2`,
    )
    .all(sessionId, threadId, messageSeq, messageId);
  if (rows.length > 1) throw new Error("persistence_ambiguous_transcript_turn");
  if (!rows.length) return;
  const event = decode(rows[0]!);
  if (
    event.type !== "turn.started" ||
    !event.turnId ||
    event.payload.messageId !== messageId
  )
    throw new Error("persistence_invalid_transcript_turn");
  return { turnId: event.turnId, seq: event.seq };
}

function assistantMessages(
  db: DatabaseSync,
  sessionId: string,
  threadId: string,
  turnId: string,
  startedSeq: number,
  throughSeq: number,
): TranscriptMessage[] {
  const rows = db
    .prepare(
      `SELECT ${eventColumns} FROM event
       WHERE session_id=? AND thread_id=? AND turn_id=? AND type='message.delta'
         AND seq>? AND seq<=? AND json_extract(payload_json,'$.publicProgress') IS NOT 1
       ORDER BY seq LIMIT ?`,
    )
    .all(sessionId, threadId, turnId, startedSeq, throughSeq, deltaLimit + 1);
  if (rows.length > deltaLimit)
    throw new Error("persistence_transcript_delta_limit");

  const messages = new Map<string, TranscriptMessage>();
  let bytes = 0;
  for (const row of rows) {
    const event = decode(row);
    if (
      event.type !== "message.delta" ||
      event.turnId !== turnId ||
      (event.itemId !== undefined && event.itemId.length > 128) ||
      typeof event.payload.delta !== "string" ||
      event.payload.publicProgress === true
    )
      throw new Error("persistence_invalid_transcript_delta");
    bytes += Buffer.byteLength(event.payload.delta);
    if (bytes > MAX_TRANSCRIPT_BYTES)
      throw new Error("persistence_transcript_message_too_large");
    const id = JSON.stringify(["assistant", turnId, event.itemId]);
    const previous = messages.get(id);
    messages.set(id, {
      id,
      role: "assistant",
      text: (previous?.text ?? "") + event.payload.delta,
      firstSeq: previous?.firstSeq ?? event.seq,
      lastSeq: event.seq,
      replyTurnId: turnId,
      ...(previous?.streaming ? { streaming: true } : {}),
    });
  }
  if (messages.size === 0) return [];

  const terminal = db
    .prepare(
      `SELECT type, seq FROM event
       WHERE session_id=? AND thread_id=? AND turn_id=?
         AND type IN ('turn.completed','turn.failed','turn.interrupted')
         AND seq>? AND seq<=? ORDER BY seq DESC LIMIT 1`,
    )
    .get(sessionId, threadId, turnId, startedSeq, throughSeq);
  let incomplete: TranscriptMessage["incomplete"];
  let streaming = !terminal;
  if (terminal?.type === "turn.failed") incomplete = "failed";
  else if (terminal?.type === "turn.interrupted") incomplete = "stopped";
  if (terminal) streaming = false;
  if (!terminal) {
    const restarted = db
      .prepare(
        `SELECT 1 AS present FROM event
         WHERE session_id=? AND thread_id=? AND type='session.status' AND seq>?
           AND json_extract(payload_json,'$.reason')='runner_restart' LIMIT 1`,
      )
      .get(sessionId, threadId, startedSeq);
    if (restarted) {
      incomplete = "unconfirmed";
      streaming = false;
    }
  }
  return [...messages.values()].map((message) => ({
    ...message,
    ...(streaming ? { streaming: true as const } : {}),
    ...(incomplete ? { incomplete } : {}),
  }));
}

function group(
  db: DatabaseSync,
  row: SqlRow,
  sessionId: string,
  threadId: string,
  throughSeq: number,
): TranscriptMessage[] {
  const event = decode(row);
  if (event.threadId !== threadId)
    throw new Error("persistence_transcript_thread_mismatch");
  if (event.type === "history.imported" || event.type === "history.forked")
    return imported(row);
  if (
    event.type !== "message.created" ||
    typeof event.payload.messageId !== "string" ||
    typeof event.payload.text !== "string"
  )
    throw new Error("persistence_invalid_transcript_message");
  const user: TranscriptMessage = {
    id: event.payload.messageId,
    role: "user",
    text: event.payload.text,
    firstSeq: event.seq,
  };
  const turn = turnForMessage(
    db,
    sessionId,
    threadId,
    event.payload.messageId,
    event.seq,
  );
  if (!turn) return [user];
  return [
    user,
    ...assistantMessages(
      db,
      sessionId,
      threadId,
      turn.turnId,
      turn.seq,
      throughSeq,
    ),
  ];
}

export function readTranscriptPage(
  db: DatabaseSync,
  sessionId: string,
  threadId: string,
  beforeSeq?: number,
): TranscriptPage {
  const throughRow = db
    .prepare("SELECT COALESCE(MAX(seq),0) AS seq FROM event WHERE session_id=?")
    .get(sessionId);
  const throughSeq = throughRow ? integer(throughRow, "seq") : 0;
  if (beforeSeq !== undefined) {
    const cursor = db
      .prepare(
        `SELECT 1 AS present FROM event
         WHERE session_id=? AND thread_id=? AND seq=? AND type IN (${messageTypes})`,
      )
      .get(sessionId, threadId, beforeSeq);
    if (!cursor) throw new Error("transcript_cursor_invalid");
  }
  const anchors = db
    .prepare(
      `SELECT ${eventColumns} FROM event
       WHERE session_id=? AND thread_id=? AND type IN (${messageTypes})
         ${beforeSeq === undefined ? "" : "AND seq<?"}
       ORDER BY seq DESC LIMIT ?`,
    )
    .all(
      sessionId,
      threadId,
      ...(beforeSeq === undefined ? [] : [beforeSeq]),
      TRANSCRIPT_PAGE_LIMIT + 1,
    );
  if (anchors.length === 0) return { messages: [], throughSeq, complete: true };

  let count = Math.min(TRANSCRIPT_PAGE_LIMIT, anchors.length);
  while (count > 0) {
    const selected = anchors.slice(0, count).reverse();
    const messages = selected.flatMap((row) =>
      group(db, row, sessionId, threadId, throughSeq),
    );
    const page: TranscriptPage = {
      messages,
      throughSeq,
      ...(anchors.length > count
        ? { beforeSeq: integer(selected[0]!, "seq") }
        : {}),
      complete: anchors.length <= count,
    };
    if (Buffer.byteLength(JSON.stringify(page)) <= MAX_TRANSCRIPT_BYTES) {
      if (!isTranscriptPage(page))
        throw new Error("persistence_invalid_transcript_page");
      return page;
    }
    count--;
  }
  throw new Error("persistence_transcript_page_too_large");
}
