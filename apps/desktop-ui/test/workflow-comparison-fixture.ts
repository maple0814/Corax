import type { CoraxEvent } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import { evidenceFixture } from "./workflow-evidence-fixture.js";

// Use identical timestamps deliberately. The order of the committed start,
// not the clock or the final position of a graph, selects the baseline.
export function comparisonFixture(
  mode: "before" | "after" | "unrelated" = "before",
  result: "success" | "unavailable" | "detached" = "success",
) {
  const { state: prior, graph: previous, rev } = evidenceFixture();
  const { state: current, graph, report } = evidenceFixture();
  const priorId = { revisionId: "old", hash: "2".repeat(64) };
  const priorRun = { ...priorId, runId: "prior" };
  Object.assign(rev, priorId);
  Object.assign(prior.plans![0].review!, priorId);
  Object.assign(previous, priorRun);
  previous.nodes[0].ms = 300;
  for (const f of prior.facts!) Object.assign(f, priorRun);
  graph.comparison = { previousRunId: previous.runId, steps: [] };
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: rev.sessionId,
  };
  function record(type: CoraxEvent["type"], payload: CoraxEvent["payload"]) {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        type,
        seq,
        eventId: `compare-${seq}`,
        occurredAt: rev.createdAt,
        sessionId: rev.sessionId,
        threadId: "root",
        version: 1,
        payload,
      },
    });
  }
  record("plan.reviewed", prior.plans![0]);
  for (const f of prior.facts!) record("run.fact", f);
  if (mode !== "after") record("workflow.graph", previous);
  if (mode === "unrelated")
    record("workflow.graph", {
      ...previous,
      runId: "intervening",
      revisionId: "different",
    });
  record("plan.reviewed", current.plans![0]);
  for (const f of current.facts!) {
    record("run.fact", f);
    if (f.index === 1 && mode === "after") record("workflow.graph", previous);
  }
  record("workflow.graph", graph);
  const binding = {
    version: 1,
    kind: "reporter",
    phase: "bound",
    model: "audit",
    runId: graph.runId,
    revisionId: graph.revisionId,
    hash: graph.hash,
    nativeThread: "independent",
    nativeTurn: "review",
  };
  record("agent.observed", binding);
  if (result === "detached")
    record("agent.observed", { ...binding, phase: "detached" });
  else
    record(
      "workflow.assessed",
      result === "success"
        ? current.assessments![0]
        : { ...current.assessments![0], result, summary: null },
    );
  state.implementations = [report];
  return { state, graph, report, previous, rev };
}
