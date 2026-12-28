import { conversationReducer } from "../src/app/conversation-reducer.js";
import { retryFixture } from "./workflow-retry-fixture.js";

export function failedAttempt(detail: string) {
  let state = retryFixture(3);
  const graph = retryFixture().workflows![0];
  graph.status = "failed";
  Object.assign(graph.nodes[0], {
    state: "failed",
    error: detail,
    evidence: 4,
    retries: [],
  });
  Object.assign(graph.nodes[1], { state: "skipped", ms: 0, evidence: 0 });
  const [start, dispatch] = state.facts!;
  const events = [
    { ...dispatch, state: "failed", index: 4, detail },
    { ...start, state: "failed", index: 5 },
    graph,
  ];
  for (const payload of events) {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        version: 1,
        seq,
        sessionId: "s",
        threadId: "root",
        eventId: "end" + seq,
        occurredAt: graph.generatedAt,
        type: payload === graph ? "workflow.graph" : "run.fact",
        payload,
      },
    });
  }
  return state;
}
