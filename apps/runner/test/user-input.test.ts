import assert from "node:assert/strict";
import test from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";

function request(
  id: number,
  threadId: string,
  turnId: string,
  itemId = "item-user-input-1",
  questions: unknown[] = [
    {
      id: "approach",
      header: "Approach",
      question: "Which approach should I use?",
      isOther: true,
      isSecret: false,
      options: [
        { label: "A", description: "Keep the current API" },
        { label: "B", description: "Replace the API" },
      ],
    },
  ],
) {
  return {
    id,
    method: "item/tool/requestUserInput",
    params: { threadId, turnId, itemId, isBlocking: true, questions },
  };
}

test("native user input returns answers to the same RPC and replays from Corax history", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "user-input-session", {
      type: "session.create",
    });
    const turn = await sendCommand(fixture, "user-input-turn", {
      type: "turn.send",
      sessionId: session.sessionId!,
      text: "Implement the request and ask me if there is a real choice.",
    });
    const requestedEventPromise = waitForMessage(
      fixture.socket,
      (frame) =>
        (frame.event as CoraxEvent | undefined)?.type ===
        "user_input.requested",
    );
    fixture.codex.emitServerRequest(
      request(42, session.threadId!, turn.turnId!),
    );
    const requestedFrame = await requestedEventPromise;
    const status = {
      type: "session.status",
      sessionId: session.sessionId!,
    } as const;
    const waiting = await sendCommand(fixture, "waiting", status);
    assert.equal(waiting.runtime?.userInputs, 1);
    assert.equal(waiting.runtime?.approvals, 0);
    assert.equal(waiting.runtime?.reclaim, "deferred");
    const requested = requestedFrame.event as CoraxEvent;
    assert.equal(requested.type, "user_input.requested");
    assert.equal(requested.turnId, turn.turnId);
    assert.equal(requested.itemId, "item-user-input-1");
    assert.equal("rpcId" in requested.payload, false);
    assert.equal("requestId" in requested.payload, false);
    const inputId = requested.payload.inputId as string;

    const badAnswer = await sendCommand(fixture, "user-input-invalid", {
      type: "user_input.respond",
      sessionId: session.sessionId!,
      inputId,
      answers: { other: ["A"] },
    });
    assert.equal(badAnswer.error?.code, "user_input_answers_invalid");
    assert.equal(fixture.codex.serverResponses.length, 0);

    const resolvedPromise = waitForMessage(
      fixture.socket,
      (frame) =>
        (frame.event as CoraxEvent | undefined)?.type === "user_input.resolved",
    );
    const answerCommand = {
      type: "user_input.respond" as const,
      sessionId: session.sessionId!,
      inputId,
      answers: { approach: ["B"] },
    };
    const answer = await sendCommand(
      fixture,
      "user-input-answer",
      answerCommand,
    );
    assert.equal(answer.ok, true);
    const resolved = (await resolvedPromise).event as CoraxEvent;
    assert.equal(
      (await sendCommand(fixture, "answered", status)).runtime?.userInputs,
      0,
    );
    assert.equal(resolved.turnId, turn.turnId);
    assert.deepEqual(fixture.codex.serverResponses, [
      {
        id: 42,
        result: { answers: { approach: { answers: ["B"] } } },
      },
    ]);
    const replay = await sendCommand(fixture, "user-input-replay", {
      type: "session.replay",
      sessionId: session.sessionId!,
      lastSeq: 0,
    });
    const events = (replay as { events?: CoraxEvent[] }).events;
    assert.ok(events?.some((event) => event.type === "user_input.requested"));
    assert.ok(events?.some((event) => event.type === "user_input.resolved"));
    assert.ok(events?.some((event) => event.type === "user_input.delivery"));
    const repeated = await sendCommand(
      fixture,
      "user-input-answer",
      answerCommand,
    );
    assert.equal(repeated.ok, true);
    assert.equal(fixture.codex.serverResponses.length, 1);
    const secondAnswer = await sendCommand(
      fixture,
      "user-input-answer-different-command",
      { ...answerCommand, answers: { approach: ["A"] } },
    );
    assert.equal(secondAnswer.error?.code, "user_input_already_resolved");
    assert.equal(fixture.codex.serverResponses.length, 1);
  } finally {
    await fixture.close();
  }
});

test("unsupported bindings, secret questions, and late answers fail closed", async () => {
  const fixture = await openFixture();
  try {
    const session = await sendCommand(fixture, "user-input-scope-session", {
      type: "session.create",
    });
    const turn = await sendCommand(fixture, "user-input-scope-turn", {
      type: "turn.send",
      sessionId: session.sessionId!,
      text: "Wait for a supported user input request.",
    });
    fixture.codex.emitServerRequest(request(51, "other-thread", turn.turnId!));
    fixture.codex.emitServerRequest(
      request(52, session.threadId!, turn.turnId!, "secret-item", [
        {
          id: "secret",
          header: "Private",
          question: "Enter a secret value",
          isSecret: true,
          options: null,
        },
      ]),
    );
    assert.equal(fixture.codex.serverRejections.length, 2);

    const requestedPromise = waitForMessage(
      fixture.socket,
      (frame) =>
        (frame.event as CoraxEvent | undefined)?.type ===
        "user_input.requested",
    );
    fixture.codex.emitServerRequest(
      request(53, session.threadId!, turn.turnId!),
    );
    const requested = (await requestedPromise).event as CoraxEvent;
    const inputId = requested.payload.inputId as string;
    fixture.codex.emitNotification("turn/completed", {
      threadId: session.threadId,
      turn: { id: turn.turnId, status: "completed" },
    });
    const expired = await waitForMessage(
      fixture.socket,
      (frame) =>
        (frame.event as CoraxEvent | undefined)?.type ===
          "user_input.resolved" &&
        (frame.event as CoraxEvent).payload.inputId === inputId,
    );
    assert.equal((expired.event as CoraxEvent).payload.status, "expired");
    const late = await sendCommand(fixture, "user-input-late", {
      type: "user_input.respond",
      sessionId: session.sessionId!,
      inputId,
      answers: { approach: ["A"] },
    });
    assert.equal(late.error?.code, "user_input_already_resolved");
    assert.equal(fixture.codex.serverResponses.length, 0);
  } finally {
    await fixture.close();
  }
});
