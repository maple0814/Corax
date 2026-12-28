import type { DatabaseSync } from "node:sqlite";
import {
  isWorkflowGraph,
  compareRuns,
  type WorkflowGraph,
} from "@corax/protocol";
import { text } from "./sqlite-values.js";

export { compareRuns };

type Snapshot = Pick<WorkflowGraph, "nodes" | "artifacts">;
export function comparisonBefore(
  db: DatabaseSync,
  session: string,
  seq: number,
  current: Snapshot,
) {
  const row = db
    .prepare(
      "SELECT payload_json FROM event WHERE session_id=? AND type='workflow.graph' AND seq<? ORDER BY seq DESC LIMIT 1",
    )
    .get(session, seq);
  if (!row) return {};
  const previous: unknown = JSON.parse(text(row, "payload_json"));
  return isWorkflowGraph(previous)
    ? { comparison: compareRuns(previous, current) }
    : {};
}
