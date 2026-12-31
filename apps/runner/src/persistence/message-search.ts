import type { DatabaseSync } from "node:sqlite";
import {
  isMessageSearchPage,
  isMessageQuery,
  messageHitLimit,
  type MessageSearchCommand,
  type MessageSearchPage,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
import { decodeEventRow } from "./event-row.js";
import { MAX_PERSISTED_JSON_BYTES, text } from "./sqlite-values.js";

const scanLimit = 256;
const byteLimit = 1024 * 1024;
function clean(value: string) {
  return value
    .normalize("NFC")
    .replace(/[\s\p{Cc}\p{Bidi_Control}\p{Cs}]+/gu, " ")
    .trim();
}
function excerpt(value: string, pattern: RegExp) {
  const visible = clean(redactSensitiveText(value, Number.MAX_SAFE_INTEGER));
  const match = pattern.exec(visible);
  if (!match) return;
  // Indices come from the original normalized text, not a case-folded copy.
  let start = Math.max(0, Math.min(match.index - 14, visible.length - 158));
  if (start && /[\uDC00-\uDFFF]/.test(visible[start])) start++;
  let end = Math.min(visible.length, start + 158);
  if (/[\uD800-\uDBFF]/.test(visible[end - 1])) end--;
  return `${start ? "…" : ""}${visible.slice(start, end)}${end < visible.length ? "…" : ""}`;
}

// Walk only this workspace's recorded questions. Never read native history, tool
// output or model responses; limit both decoded bytes and returned excerpts.
export function searchMessages(
  db: DatabaseSync,
  workspace: string,
  workspaceId: string,
  command: MessageSearchCommand,
): MessageSearchPage {
  if (!isMessageQuery(command.query)) throw Error("history_unavailable");
  const pattern = new RegExp(
    clean(command.query).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
    "iu",
  );
  const rows = db.prepare(`SELECT e.* FROM event e
    JOIN conversation c ON c.conversation_id=e.session_id
    JOIN thread t ON t.conversation_id=c.conversation_id AND t.codex_thread_id=e.thread_id
    JOIN workspace w ON w.workspace_id=c.workspace_id AND w.identity=t.workspace_identity
    WHERE w.workspace_id=? AND w.canonical_path=? AND w.identity=c.workspace_id
      AND NOT EXISTS (SELECT 1 FROM desk_record_v1 d WHERE d.owner=c.conversation_id
        AND d.name='organization' AND json_extract(d.value,'$.thread')=t.codex_thread_id
        AND json_extract(d.value,'$.marks.archived')=1)
      AND e.type='message.created' AND e.seq < ? ORDER BY e.seq DESC LIMIT ?`);
  const page: MessageSearchPage = { workspace, hits: [] };
  let count = 0,
    bytes = 0,
    previous: number | undefined;
  for (const row of rows.iterate(
    workspaceId,
    workspace,
    command.before ?? Number.MAX_SAFE_INTEGER,
    scanLimit + 1,
  )) {
    const size = Buffer.byteLength(text(row, "payload_json"));
    if (size > MAX_PERSISTED_JSON_BYTES) throw Error("history_unavailable");
    if (
      previous &&
      (count === scanLimit ||
        bytes + size > byteLimit ||
        page.hits.length === messageHitLimit)
    ) {
      page.nextBefore = previous;
      break;
    }
    count++;
    bytes += size;
    const event = decodeEventRow(row, 0);
    if (
      !event.threadId ||
      event.type !== "message.created" ||
      typeof event.payload.text !== "string"
    )
      throw Error("history_unavailable");
    previous = event.seq;
    if (page.hits.some((hit) => hit.id === event.sessionId)) continue;
    const preview = excerpt(event.payload.text, pattern);
    if (preview)
      page.hits.push({
        id: event.sessionId,
        threadId: event.threadId,
        seq: event.seq,
        occurredAt: event.occurredAt,
        excerpt: preview,
      });
  }
  if (!isMessageSearchPage(page)) throw Error("history_unavailable");
  return page;
}
