import {
  contextOrder,
  contextSources,
  handoffTool,
  isCoraxEvent,
  remoteRef,
  type CoraxEvent,
  type ApiResponseReceipt,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import type { ConversationUiState } from "../src/app/conversation-state.js";

export const apiResponses: ApiResponseReceipt[] = [
  { model: "service/snapshot-1", usage: { input: 123, output: 7, total: 130 } },
  {
    model: "service/" + "x".repeat(120),
    usage: { input: 11, output: 2, total: 13 },
  },
];
export const connectionIds = [
  "11111111-1111-4111-8111-111111111111",
  "11111111-1111-4111-8111-111111111112",
];

export function connectionHistory() {
  const f = apiResponseFixture([]);
  f.emit(
    "turn.failed",
    { status: "failed", code: "command_failed" },
    "api-turn",
  );
  f.emit(
    "turn.started",
    {
      status: "running",
      source: "native",
      nativeThread: "same-name",
      main: "codex",
      model: "requested-alias",
    },
    "native",
  );
  f.emit("turn.completed", { status: "completed", main: "codex" }, "native");
  f.emit(
    "turn.started",
    {
      status: "running",
      source: "api",
      main: remoteRef(connectionIds[1], "requested-alias"),
      model: "requested-alias",
    },
    "later",
  );
  return f;
}
export function apiResponseFixture(
  responses: ApiResponseReceipt[] = apiResponses,
  firstResponse?: ApiResponseReceipt,
) {
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: "api-session",
    threadId: "logical-api",
  };
  const events: CoraxEvent[] = [];
  const emit = (
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    turnId?: string,
    itemId?: string,
  ) => {
    const seq = state.lastSequence + 1;
    const event = {
      version: 1,
      type,
      payload,
      sessionId: "api-session",
      threadId: "logical-api",
      turnId,
      itemId,
      seq,
      eventId: "api-" + seq,
      occurredAt: "2026-12-25T00:00:00Z",
    } satisfies CoraxEvent;
    if (!isCoraxEvent(event)) throw new Error("api_fixture_invalid");
    events.push(event);
    state = conversationReducer(state, { type: "runner_event", event });
  };
  emit("turn.starting", {
    status: "starting",
    context: {
      version: 1,
      bytes: 400,
      tokenEstimate: 100,
      historyThroughSeq: responses.length === 2 || firstResponse ? 1 : 0,
      fragments: contextOrder.map((source) => ({
        source,
        ...contextSources[source],
        state: "included",
        bytes: 40,
        truncated: false,
        redacted: false,
        persistBody: false,
      })),
    },
  });
  emit(
    "turn.started",
    {
      status: "running",
      source: "api",
      main: remoteRef(connectionIds[0], "requested-alias"),
      model: "requested-alias",
      ...(responses.length === 2 || firstResponse
        ? { handoff: "a".repeat(64), handoffTool, throughSeq: 1 }
        : {}),
    },
    "api-turn",
  );
  if (responses.length === 2 || firstResponse)
    emit(
      "item.completed",
      {
        method: "corax.read_handoff.v1",
        handoff: "a".repeat(64),
        ...(firstResponse ? { firstResponse } : {}),
      },
      "api-turn",
      "handoff-item",
    );
  if (responses.length)
    emit("agent.observed", { version: 1, kind: "api", responses }, "api-turn");
  return { state, events, emit, current: () => state };
}
