import type { DatabaseSync } from "node:sqlite";
import { isPlanView } from "@corax/protocol";
import { integer, text } from "./sqlite-values.js";
export class InvalidPlanHistory extends Error {}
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
