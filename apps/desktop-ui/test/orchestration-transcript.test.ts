import assert from "node:assert/strict";
import test from "node:test";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import { retryFixture } from "./workflow-retry-fixture.js";

const occurredAt = "2026-12-30T00:00:00.000Z";
function event(
  seq: number,
  type: "turn.started" | "message.delta" | "plan.revised",
  turnId: string,
  payload: Record<string, unknown> = {},
) {
  return {
    version: 1 as const,
    eventId: `event-${seq}`,
    seq,
    type,
    sessionId: "session-1",
    threadId: "thread-1",
    turnId,
    occurredAt,
    payload,
  };
}

test("planner JSON stays out of the conversation while its plan remains reviewable", () => {
  const plan = structuredClone(retryFixture(0).plans!.at(-1)!);
  delete plan.review;
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: "session-1",
    threadId: "thread-1",
  };
  state = conversationReducer(state, {
    type: "send_requested",
    message: {
      id: "request-1",
      role: "user",
      text: "/corax orchestrate compare two strategies",
    },
  });
  assert.equal(state.orchestrationPending, true);
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(1, "turn.started", "turn-plan"),
  });
  assert.equal(state.orchestrationPending, false);
  assert.deepEqual(state.orchestrationTurnIds, ["turn-plan"]);
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "message.delta", "turn-plan", {
      itemId: "json",
      delta: '{"summary":"internal proposal"}',
    }),
  });
  assert.equal(state.messages.length, 1);
  assert.equal(state.messages[0]?.role, "user");
  state = conversationReducer(state, {
    type: "runner_event",
    event: {
      ...event(3, "plan.revised", "turn-plan", plan),
      payload: plan,
    },
  });
  assert.equal(
    state.plans?.at(-1)?.revision.revisionId,
    plan.revision.revisionId,
  );
  assert.equal(
    state.messages.some((message) =>
      message.text.includes("internal proposal"),
    ),
    false,
  );
});

test("plan replay removes an older raw planner response", () => {
  const plan = structuredClone(retryFixture(0).plans!.at(-1)!);
  delete plan.review;
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: "session-1",
    threadId: "thread-1",
    messages: [
      {
        id: "request-1",
        role: "user" as const,
        text: "/corax orchestrate compare two strategies",
        firstSeq: 1,
      },
      {
        id: "internal",
        role: "assistant" as const,
        text: '{"summary":"internal proposal"}',
        replyTurnId: "turn-plan",
        firstSeq: 2,
      },
    ],
  };
  state = conversationReducer(state, {
    type: "runner_event",
    event: {
      ...event(3, "plan.revised", "turn-plan", plan),
      payload: plan,
    },
  });
  assert.equal(state.messages.length, 1);
  assert.equal(
    state.messages[0]?.text,
    "/corax orchestrate compare two strategies",
  );
});

test("a later transcript page cannot restore planner JSON for a known plan turn", () => {
  const plan = structuredClone(retryFixture(0).plans!.at(-1)!);
  delete plan.review;
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: "session-1",
    threadId: "thread-1",
    orchestrationTurnIds: ["turn-plan"],
  };
  state = conversationReducer(state, {
    type: "transcript_page",
    mode: "replace",
    page: {
      messages: [
        {
          id: "request-1",
          role: "user",
          text: "/corax orchestrate compare two strategies",
          firstSeq: 1,
        },
        {
          id: "planner-json",
          role: "assistant",
          text: '{"summary":"internal proposal"}',
          firstSeq: 2,
          replyTurnId: "turn-plan",
        },
        {
          id: "ordinary-reply",
          role: "assistant",
          text: "Normal conversation reply.",
          firstSeq: 3,
          replyTurnId: "turn-chat",
        },
      ],
      throughSeq: 3,
      complete: true,
    },
  });
  assert.deepEqual(
    state.messages.map((message) => message.id),
    ["request-1", "ordinary-reply"],
  );
  assert.equal(state.messages.at(-1)?.text, "Normal conversation reply.");
});
