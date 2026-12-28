import {
  remoteRef,
  type ApiResponseReceipt,
  type CoraxEvent,
  type RunFact,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import { retryFixture } from "./workflow-retry-fixture.js";

// All four instances finish at the same instant. Even the last eight
// characters of both turn IDs and both call IDs match.
type Service = { id: string; receipt: ApiResponseReceipt };
export function sameNameFixture(connection?: string | [Service, Service]) {
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: "s",
  };
  function emit(
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    turnId?: string,
  ) {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        version: 1,
        sessionId: "s",
        threadId: "root",
        eventId: `e${seq}`,
        seq,
        type,
        turnId,
        payload,
        occurredAt: "2026-12-24T00:00:00Z",
      },
    });
  }
  for (const turn of ["a-12345678", "b-12345678"]) {
    emit(
      "turn.started",
      { source: "native", model: "same", nativeThread: "root" },
      turn,
    );
    emit("turn.completed", {}, turn);
  }
  for (const n of [1, 2]) {
    const plan = retryFixture(0).plans![0];
    const revision = { revisionId: `rev${n}`, hash: String(n).repeat(64) };
    Object.assign(plan.revision, revision);
    Object.assign(plan.review!, revision);
    plan.revision.draft.steps.pop();
    plan.revision.executors![0].harness = "api";
    const service = Array.isArray(connection) ? connection[n - 1] : undefined;
    if (service) {
      plan.revision.executors![0].ref = remoteRef(service.id, "same");
    } else if (typeof connection === "string") {
      plan.revision.executors![0].ref = remoteRef(connection, "same");
      if (n === 2) plan.revision.executors![0].version = "different";
    }
    emit("plan.reviewed", plan);
    const run = { ...revision, runId: `run${n}-12345678` };
    const step = {
      ...run,
      stepId: "a",
      attempt: 1,
      model: "same",
      harness: "api",
      identity: "v1",
    };
    const callId = `call${n}-12345678`;
    const facts: RunFact[] = [
      { ...run, index: 1, state: "started" },
      { ...step, index: 2, state: "dispatch", inputs: [] },
      { ...step, index: 3, state: "bound", callId },
      {
        ...step,
        index: 4,
        state: "succeeded",
        ...(service
          ? { apiResponse: { callId, receipt: service.receipt } }
          : {}),
      },
      { ...run, index: 5, state: "completed" },
    ];
    for (const fact of facts) emit("run.fact", fact);
  }
  return state;
}
