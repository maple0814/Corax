import {
  isSessionMarks,
  type SessionMarks,
  type SessionShelf,
} from "@corax/protocol";
export function readMarks(record: unknown, thread: string): SessionMarks {
  if (record === undefined)
    return { revision: 0, pinned: false, favorite: false, archived: false };
  if (
    !record ||
    typeof record !== "object" ||
    !("thread" in record) ||
    record.thread !== thread ||
    !("marks" in record) ||
    !isSessionMarks(record.marks)
  )
    throw Error("desk_scope");
  return record.marks;
}
// Never interpolate a user-provided filter or identifier into SQL.
export function organizationQuery(shelf?: SessionShelf | "pinned") {
  if (!shelf) return { columns: "", join: "", filter: "" };
  const archived = "coalesce(json_extract(d.value,'$.marks.archived'),0)";
  const pinned = "coalesce(json_extract(d.value,'$.marks.pinned'),0)";
  const inbox = shelf === "reviews" || shelf === "outcomes";
  // Match the last event first. Filtering for revisions or failures inside
  // the subquery would resurrect superseded decisions and successful retries.
  const review = `(SELECT CASE WHEN p.type='plan.revised' AND json_extract(p.payload_json,'$.revision.sessionId')=c.conversation_id THEN json_extract(p.payload_json,'$.revision.revisionId') END
     FROM event p WHERE p.session_id=c.conversation_id AND p.thread_id=t.codex_thread_id AND p.type IN ('plan.revised','plan.reviewed','plan.invalid') ORDER BY p.seq DESC LIMIT 1)`;
  const failedRun = `(SELECT CASE WHEN f.type='run.fact' AND json_extract(f.payload_json,'$.state')='failed' AND json_extract(f.payload_json,'$.stepId') IS NULL THEN json_extract(f.payload_json,'$.revisionId') END
     FROM event f WHERE f.session_id=c.conversation_id AND f.thread_id=t.codex_thread_id AND f.type IN ('run.fact','message.created','plan.revised','plan.invalid') ORDER BY f.seq DESC LIMIT 1)`;
  const failedTurn = `(SELECT f.turn_id FROM event f WHERE f.session_id=c.conversation_id AND f.thread_id=t.codex_thread_id AND f.type='turn.failed' ORDER BY f.seq DESC LIMIT 1)`;
  const filter = {
    reviews: `${archived}=0 AND review_id IS NOT NULL`,
    outcomes: `${archived}=0 AND review_id IS NULL AND (c.status='failed' OR failed_run IS NOT NULL OR unread_seq IS NOT NULL)`,
    recent: `${archived}=0 AND ${pinned}=0`,
    pinned: `${archived}=0 AND ${pinned}=1`,
    favorites: `${archived}=0 AND json_extract(d.value,'$.marks.favorite')=1`,
    archived: `${archived}=1`,
  }[shelf];
  return {
    columns: `, d.value AS organization,
      COALESCE(length(json_extract(draft.value,'$.text')),0)>0 AS has_draft,
      CASE WHEN reading.owner IS NOT NULL THEN (
        SELECT e.seq FROM event e WHERE e.session_id=c.conversation_id AND e.thread_id=t.codex_thread_id
        AND e.type='turn.completed' AND e.seq>json_extract(reading.value,'$.state.seen')
        AND EXISTS (SELECT 1 FROM event m WHERE m.session_id=e.session_id AND m.thread_id=e.thread_id
          AND m.turn_id=e.turn_id AND m.type='message.delta' AND m.seq<e.seq
          AND json_extract(m.payload_json,'$.publicProgress') IS NOT 1 AND length(json_extract(m.payload_json,'$.delta'))>0)
        ORDER BY e.seq DESC LIMIT 1) END AS unread_seq${inbox ? `, ${review} AS review_id, COUNT(*) OVER () AS inbox_total` : ""}${shelf === "outcomes" ? `, ${failedRun} AS failed_run, CASE WHEN c.status='failed' THEN ${failedTurn} END AS failed_turn` : ""}`,
    join: `LEFT JOIN desk_record_v1 d ON d.owner=c.conversation_id AND d.name='organization' AND json_extract(d.value,'$.thread')=t.codex_thread_id
      LEFT JOIN desk_record_v1 draft ON draft.owner=c.conversation_id AND draft.name='draft' AND json_extract(draft.value,'$.thread')=t.codex_thread_id
      LEFT JOIN desk_record_v1 reading ON reading.owner=c.conversation_id AND reading.name='reading' AND json_extract(reading.value,'$.thread')=t.codex_thread_id`,
    filter: ` AND ${filter}`,
  };
}
