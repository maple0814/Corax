import type { DatabaseSync } from "node:sqlite";
import {
  isRunFact,
  isSteeringReceipt,
  matchesSteering,
  runEnded,
  type RunFact,
  type SteeringStatus,
} from "@corax/protocol";
import { text } from "./sqlite-values.js";

// Only ordinals and fixed receipt states may leave the workspace. The graph
// has already been verified; bind each receipt to its exact open attempt.
export type SteeringHistory = Map<
  string,
  Record<number, Exclude<SteeringStatus, "pending">>
>;
export function steeringHistory(
  db: DatabaseSync,
  session: string,
  runId: string,
): SteeringHistory {
  const history: SteeringHistory = new Map();
  const scope = "session_id=? AND json_extract(payload_json,'$.runId')=?";
  if (
    !db
      .prepare(
        "SELECT 1 FROM event WHERE type='attempt.steering' AND " +
          scope +
          " LIMIT 1",
      )
      .get(session, runId)
  )
    return history;
  const rows = db
    .prepare(
      "SELECT type,payload_json FROM event WHERE type IN ('run.fact','attempt.steering') AND " +
        scope +
        " ORDER BY seq LIMIT 4353",
    )
    .all(session, runId);
  const active = new Map<string, { fact: RunFact; status?: SteeringStatus }>();
  let ended = false;
  for (const row of rows) {
    if (ended) throw Error("event_replay_incomplete");
    const p: unknown = JSON.parse(text(row, "payload_json"));
    if (row.type === "run.fact") {
      if (!isRunFact(p)) throw Error("event_replay_incomplete");
      ended = runEnded(p);
      if (p.stepId) {
        if (p.steer) active.set(p.stepId, { fact: p });
        else active.delete(p.stepId);
      }
      continue;
    }
    if (!isSteeringReceipt(p)) throw Error("event_replay_incomplete");
    const owner = active.get(p.stepId);
    if (
      !owner ||
      !matchesSteering(owner.fact, p) ||
      (p.status === "pending"
        ? owner.status !== undefined
        : owner.status !== "pending")
    )
      throw Error("event_replay_incomplete");
    owner.status = p.status;
    const statuses = history.get(p.stepId) ?? {};
    statuses[p.attempt] = p.status === "pending" ? "unknown" : p.status;
    history.set(p.stepId, statuses);
  }
  if (!ended || rows.length > 4352) throw Error("event_replay_incomplete");
  return history;
}
