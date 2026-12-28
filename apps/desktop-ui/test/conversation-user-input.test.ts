import assert from "node:assert/strict";
import test from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import {
  activeUserInput,
  visibleUserInput,
} from "../src/features/conversation/user-input-projection.js";

const inputId = "9f75bcb0-bc64-4d39-b677-e1f5257d7f83";
const questions = [
  {
    id: "approach",
    header: "Approach",
    question: "Which approach?",
    isOther: true,
    options: [
      { label: "A", description: "Keep the current API" },
      { label: "B", description: "Replace the API" },
    ],
  },
];

function event(
  eventId: string,
  seq: number,
  type: CoraxEvent["type"],
  payload: Record<string, unknown>,
): CoraxEvent {
  return {
    version: 1,
    eventId,
    seq,
    type,
    sessionId: "session-1",
    threadId: "thread-1",
    turnId: "turn-1",
    itemId: "item-1",
    occurredAt: "2026-12-28T00:00:00.000Z",
    payload,
  };
}

function activeState() {
  return {
    ...initialConversationState,
    sessionId: "session-1",
    threadId: "thread-1",
    turnId: "turn-1",
    turnStatus: "running" as const,
  };
}

test("replay projects one pending card, answer, and delivery state on its turn", () => {
  const requested = event("event-1", 1, "user_input.requested", {
    inputId,
    status: "pending",
    questions,
  });
  const pending = conversationReducer(activeState(), {
    type: "runner_event",
    event: requested,
    direct: false,
  });
  assert.equal(
    activeUserInput(pending.userInputs, pending.turnId)?.inputId,
    inputId,
  );
  assert.equal(pending.userInputs.length, 1);

  const answered = conversationReducer(pending, {
    type: "runner_event",
    event: event("event-2", 2, "user_input.resolved", {
      inputId,
      status: "answered",
      answers: { approach: ["Other design"] },
    }),
    direct: false,
  });
  assert.equal(answered.userInputs[0]?.status, "answered");
  assert.equal(answered.userInputs[0]?.delivery, "pending");

  const delivered = conversationReducer(answered, {
    type: "runner_event",
    event: event("event-3", 3, "user_input.delivery", {
      inputId,
      status: "sent",
    }),
    direct: false,
  });
  assert.equal(delivered.userInputs[0]?.delivery, "sent");
  assert.equal(
    activeUserInput(delivered.userInputs, delivered.turnId)?.status,
    "answered",
  );
});

test("turn terminal and restart replay close pending inputs without answering another turn", () => {
  const pending = conversationReducer(activeState(), {
    type: "runner_event",
    event: event("event-1", 1, "user_input.requested", {
      inputId,
      status: "pending",
      questions,
    }),
    direct: false,
  });
  const terminal = conversationReducer(pending, {
    type: "runner_event",
    event: event("event-2", 2, "turn.completed", { status: "completed" }),
    direct: false,
  });
  assert.equal(terminal.userInputs[0]?.status, "expired");
  assert.equal(
    activeUserInput(terminal.userInputs, "turn-1")?.status,
    "expired",
  );
  assert.equal(visibleUserInput(terminal)?.status, "expired");
  assert.equal(visibleUserInput(terminal)?.inputId, inputId);
  const nextTurn = conversationReducer(terminal, {
    type: "runner_event",
    event: { ...event("event-3", 3, "turn.started", {}), turnId: "turn-2" },
    direct: false,
  });
  assert.equal(visibleUserInput(nextTurn), undefined);

  const answered = conversationReducer(
    conversationReducer(activeState(), {
      type: "runner_event",
      event: event("event-3", 1, "user_input.requested", {
        inputId,
        status: "pending",
        questions,
      }),
      direct: false,
    }),
    {
      type: "runner_event",
      event: event("event-4", 2, "user_input.resolved", {
        inputId,
        status: "answered",
        answers: { approach: ["A"] },
      }),
      direct: false,
    },
  );
  const restart = conversationReducer(answered, {
    type: "runner_event",
    event: {
      ...event("event-5", 3, "session.status", {
        status: "interrupted",
        reason: "runner_restart",
      }),
      turnId: undefined,
      itemId: undefined,
    },
    direct: false,
  });
  assert.equal(restart.userInputs[0]?.delivery, "unknown");
  assert.equal(visibleUserInput(restart)?.delivery, "unknown");
});

test("session failure and close retain a closed card after clearing the active turn", () => {
  const pending = conversationReducer(activeState(), {
    type: "runner_event",
    event: event("event-1", 1, "user_input.requested", {
      inputId,
      status: "pending",
      questions,
    }),
    direct: false,
  });
  const failed = conversationReducer(pending, {
    type: "runner_event",
    event: {
      ...event("event-2", 2, "session.status", { status: "failed" }),
      turnId: undefined,
      itemId: undefined,
    },
    direct: false,
  });
  assert.equal(failed.turnId, undefined);
  assert.equal(visibleUserInput(failed)?.status, "expired");

  const closed = conversationReducer(pending, {
    type: "runner_event",
    event: {
      ...event("event-3", 2, "session.status", { status: "closed" }),
      turnId: undefined,
      itemId: undefined,
    },
    direct: false,
  });
  assert.equal(closed.turnId, undefined);
  assert.equal(visibleUserInput(closed)?.status, "expired");
});

test("closed runtime questions remain visible for their settled turn", () => {
  const closed = {
    inputId,
    turnId: "turn-1",
    itemId: "item-1",
    questions,
    status: "expired" as const,
  };
  assert.equal(activeUserInput([closed], "turn-1")?.status, "expired");
  assert.equal(activeUserInput([closed], "turn-2"), undefined);
});
