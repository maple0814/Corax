import { isCoraxEvent, type CoraxEvent } from "@corax/protocol";
import {
  integer,
  isRecord,
  optionalText,
  text,
  type SqlRow,
} from "./sqlite-values.js";

export function decodeEventRow(
  row: SqlRow,
  previousSessionSeq?: number,
): CoraxEvent {
  const payload: unknown = JSON.parse(text(row, "payload_json"));
  if (!isRecord(payload)) throw new Error("persistence_invalid_event_payload");
  const candidate = {
    version: 1,
    eventId: text(row, "event_id"),
    seq: integer(row, "seq"),
    ...(previousSessionSeq === undefined ? {} : { previousSessionSeq }),
    type: text(row, "type") as CoraxEvent["type"],
    sessionId: text(row, "session_id"),
    threadId: optionalText(row, "thread_id"),
    turnId: optionalText(row, "turn_id"),
    itemId: optionalText(row, "item_id"),
    occurredAt: text(row, "occurred_at"),
    payload,
  } satisfies CoraxEvent;
  if (!isCoraxEvent(candidate)) throw new Error("persistence_invalid_event");
  return candidate;
}
