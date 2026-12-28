import assert from "node:assert/strict";
import test from "node:test";
import {
  isCoraxCommand,
  isCoraxEvent,
  isUserInputEventPayload,
  type CoraxEvent,
} from "../src/index.js";

const inputId = "9f75bcb0-bc64-4d39-b677-e1f5257d7f83";
const questions = [
  {
    id: "implementation",
    header: "Approach",
    question: "Which implementation should I use?",
    isOther: true,
    options: [
      { label: "A", description: "Keep the existing interface" },
      { label: "B", description: "Replace the interface" },
    ],
  },
];

test("validates the native user-input command and requested/resolved events", () => {
  const command = {
    type: "user_input.respond",
    sessionId: "session-1",
    inputId,
    answers: { implementation: ["A"] },
  };
  assert.equal(isCoraxCommand(command), true);
  assert.equal(
    isCoraxCommand({ ...command, answers: { unknown: ["A"] } }),
    true,
  );
  assert.equal(
    isCoraxCommand({ ...command, answers: { implementation: [""] } }),
    false,
  );

  const base: CoraxEvent = {
    version: 1,
    eventId: "event-1",
    seq: 1,
    type: "user_input.requested",
    sessionId: "session-1",
    threadId: "thread-1",
    turnId: "turn-1",
    itemId: "item-1",
    occurredAt: "2026-12-28T00:00:00.000Z",
    payload: { inputId, status: "pending", questions },
  };
  assert.equal(isCoraxEvent(base), true);
  assert.equal(
    isUserInputEventPayload(
      { inputId, status: "answered", answers: { implementation: ["A"] } },
      "user_input.resolved",
    ),
    true,
  );
  assert.equal(
    isCoraxEvent({
      ...base,
      eventId: "event-2",
      seq: 2,
      type: "user_input.delivery",
      payload: { inputId, status: "sent", rpcId: 42 },
    }),
    false,
  );
  assert.equal(
    isCoraxEvent({
      ...base,
      type: "user_input.requested",
      payload: {
        inputId,
        status: "pending",
        questions: [questions[0], questions[0]],
      },
    }),
    false,
  );
  assert.equal(
    isCoraxEvent({
      ...base,
      payload: {
        inputId,
        status: "pending",
        questions: [{ ...questions[0]!, question: "Bad\u0000question" }],
      },
    }),
    false,
  );
});
