import type { DatabaseSync } from "node:sqlite";
import {
  isWorkflowGraph,
  type WorkflowDifference,
  type WorkflowGraph,
} from "@corax/protocol";
import { text } from "./sqlite-values.js";

type Snapshot = Pick<WorkflowGraph, "nodes" | "artifacts">;
function files(g: Snapshot, id: string) {
  return g.artifacts
    .filter((a) => a.stepId === id)
    .map((a) => JSON.stringify([a.action, a.file, a.sha256]))
    .sort();
}
export function compareRuns(
  previous: WorkflowGraph,
  current: Snapshot,
): WorkflowDifference {
  const steps: WorkflowDifference["steps"] = [];
  const ids = new Set(
    [...previous.nodes, ...current.nodes].map((n) => n.stepId),
  );
  for (const stepId of ids) {
    const a = previous.nodes.find((n) => n.stepId === stepId),
      b = current.nodes.find((n) => n.stepId === stepId);
    const fields: WorkflowDifference["steps"][number]["fields"] = [];
    if (!a || !b) fields.push(a ? "removed" : "added");
    else {
      if (a.harness !== b.harness || a.model !== b.model) fields.push("model");
      if (a.state !== b.state || a.error !== b.error) fields.push("status");
      if (a.title !== b.title || a.description !== b.description)
        fields.push("description");
      if (a.retries.length !== b.retries.length) fields.push("retries");
      if (
        JSON.stringify([...a.dependsOn].sort()) !==
        JSON.stringify([...b.dependsOn].sort())
      )
        fields.push("dependencies");
      if (
        JSON.stringify(files(previous, stepId)) !==
        JSON.stringify(files(current, stepId))
      )
        fields.push("artifacts");
    }
    if (fields.length) steps.push({ stepId, fields });
  }
  return { previousRunId: previous.runId, steps };
}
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
