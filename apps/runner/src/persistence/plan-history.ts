import type { DatabaseSync } from "node:sqlite";
import {
  isPlanView,
  nextExecutorReturn,
  planWindow,
  type PlanRevision,
  type ExecutorReturn,
} from "@corax/protocol";
import { integer, text, optionalText } from "./sqlite-values.js";
export class InvalidPlanHistory extends Error {}
export function readExecutorReturn(db: DatabaseSync, sessionId: string) {
  const rows = db
    .prepare(
      `SELECT type,turn_id,item_id,payload_json FROM event
    WHERE session_id=? AND type IN ('plan.revised','plan.invalid')
    ORDER BY seq DESC LIMIT ?`,
    )
    .all(sessionId, planWindow);
  let parent: PlanRevision | undefined;
  let choice: ExecutorReturn | undefined;
  for (const row of rows.reverse()) {
    if (row.type === "plan.invalid") {
      parent = choice = undefined;
      continue;
    }
    const value: unknown = JSON.parse(text(row, "payload_json"));
    if (
      !isPlanView(value) ||
      value.review ||
      value.revision.sessionId !== sessionId
    )
      throw new InvalidPlanHistory("invalid_persisted_plan");
    choice = nextExecutorReturn(
      parent,
      value.revision,
      {
        itemId: optionalText(row, "item_id"),
        turnId: optionalText(row, "turn_id"),
      },
      choice,
    );
    parent = value.revision;
  }
  return choice;
}

export function readPlanBefore(
  db: DatabaseSync,
  sessionId: string,
  before = Number.MAX_SAFE_INTEGER,
) {
  const row = db
    .prepare(
      "SELECT seq,type,payload_json FROM event WHERE session_id=? AND seq < ? AND type IN ('plan.revised','plan.reviewed','plan.invalid') ORDER BY seq DESC LIMIT 1",
    )
    .get(sessionId, before);
  if (!row || row.type === "plan.invalid") return;
  const value: unknown = JSON.parse(text(row, "payload_json"));
  if (
    !isPlanView(value) ||
    value.revision.sessionId !== sessionId ||
    (row.type === "plan.reviewed") !== !!value.review
  )
    throw new InvalidPlanHistory("invalid_persisted_plan");
  if (value.review) {
    const proposed = db
      .prepare(
        "SELECT type,payload_json FROM event WHERE session_id=? AND seq < ? AND type IN ('plan.revised','plan.reviewed','plan.invalid') ORDER BY seq DESC LIMIT 1",
      )
      .get(sessionId, integer(row, "seq"));
    if (
      !proposed ||
      proposed.type !== "plan.revised" ||
      text(proposed, "payload_json") !==
        JSON.stringify({ revision: value.revision })
    )
      throw new InvalidPlanHistory("invalid_persisted_plan");
  }
  return value;
}
