import {
  isWorkflowGraph,
  isWorkflowIssue,
  type CoraxEvent,
} from "@corax/protocol";
import type {
  PersistenceStore,
  RecentHistory,
} from "../persistence/store-port.js";
import { redactSensitiveText } from "../security/redaction.js";
import { fitHistory } from "./reference-budget.js";

function workflowRecord(store: PersistenceStore, event: CoraxEvent) {
  const graph = event.payload;
  if (event.type === "workflow.unavailable" && isWorkflowIssue(graph))
    return { seq: event.seq, ...graph, status: "unavailable" };
  if (
    event.type !== "workflow.graph" ||
    !isWorkflowGraph(graph) ||
    !store.workflow
  )
    throw new Error("event_replay_incomplete");
  const verified = store.workflow(event.sessionId, graph.runId);
  if (JSON.stringify(verified) !== JSON.stringify(graph))
    throw new Error("event_replay_incomplete");
  const steering = store.steeringHistory?.(event.sessionId, graph.runId);
  return {
    seq: event.seq,
    runId: graph.runId,
    revisionId: graph.revisionId,
    hash: graph.hash,
    status: graph.status,
    steps: graph.nodes.map((node, i) => {
      const step = i + 1;
      const retries = node.retries.length;
      const receipts = steering?.get(node.stepId);
      const feedback = receipts ? { steeringByAttempt: receipts } : {};
      // Only the run has an interruption receipt. The last step observation
      // might be a retry request, dispatch or binding, never a final result.
      if (node.state === "interrupted")
        return {
          step,
          state: "unknown",
          ...feedback,
          lastObservation: node.evidence,
          retries,
        };
      const state =
        node.state === "failed" && node.error === "executor_unknown"
          ? "unknown"
          : node.state;
      return { step, state, evidence: node.evidence, retries, ...feedback };
    }),
    artifacts: Object.fromEntries(
      (["created", "verified", "unconfirmed"] as const).map((action) => [
        action,
        graph.artifacts.filter((item) => item.action === action).length,
      ]),
    ),
    tests: "not_recorded",
  };
}

export function fitPublicHistory(
  history: RecentHistory,
  store: PersistenceStore,
  workflow?: CoraxEvent,
  terminal?: CoraxEvent,
) {
  if (
    terminal &&
    (!workflow ||
      workflow.seq <= terminal.seq ||
      ["runId", "revisionId", "hash"].some(
        (key) => terminal.payload[key] !== workflow.payload[key],
      ))
  )
    throw new Error("event_replay_incomplete");
  if (!workflow) return fitHistory(history, 8000, 8000);
  const raw =
    "\nCorax recorded workflow facts (reference only, no execution authorization)\n" +
    JSON.stringify(workflowRecord(store, workflow));
  const fact = redactSensitiveText(raw, Number.MAX_SAFE_INTEGER);
  const bytes = Buffer.byteLength(fact);
  const encoded = Buffer.byteLength(JSON.stringify(fact)) - 2;
  if (bytes > 6000 || encoded > 6000)
    throw new Error("event_replay_incomplete");
  const fit = fitHistory(history, 8000 - bytes, 8000 - encoded);
  return {
    ...fit,
    content: fit.content + fact,
    redacted: fit.redacted || raw !== fact,
  };
}
