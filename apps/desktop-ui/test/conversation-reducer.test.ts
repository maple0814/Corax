import assert from "node:assert/strict";
import test from "node:test";
import type {
  CoraxCommandResultEnvelope,
  CoraxEvent,
  CoraxEventType,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
  type RunnerCommandType,
} from "../src/app/conversation-reducer.js";

const occurredAt = "2026-12-21T02:00:00.000Z";

function event(
  seq: number,
  type: CoraxEventType,
  values: Partial<
    Pick<
      CoraxEvent,
      "sessionId" | "threadId" | "turnId" | "itemId" | "eventId" | "payload"
    >
  > = {},
): CoraxEvent {
  return {
    version: 1,
    eventId: values.eventId ?? `event-${seq}`,
    seq,
    type,
    sessionId: values.sessionId ?? "session-1",
    threadId: values.threadId ?? "thread-1",
    turnId: values.turnId,
    itemId: values.itemId,
    occurredAt,
    payload: values.payload ?? {},
  };
}

function result(
  ok: true,
  values?: Partial<CoraxCommandResultEnvelope>,
): CoraxCommandResultEnvelope;
function result(
  ok: false,
  values: {
    error: { code: string; message: string };
  } & Partial<CoraxCommandResultEnvelope>,
): CoraxCommandResultEnvelope;
function result(
  ok: boolean,
  values: Partial<CoraxCommandResultEnvelope> = {},
): CoraxCommandResultEnvelope {
  return {
    version: 1,
    kind: "result",
    requestId: "request-1",
    ok,
    ...values,
  } as CoraxCommandResultEnvelope;
}

function command(
  state: ConversationUiState,
  commandType: RunnerCommandType,
  value: CoraxCommandResultEnvelope,
): ConversationUiState {
  return conversationReducer(state, {
    type: "command_result",
    commandType,
    result: value,
  });
}

function withSession(): ConversationUiState {
  return command(
    initialConversationState,
    "session.create",
    result(true, { sessionId: "session-1", threadId: "thread-1" }),
  );
}

function beginTurn(state = withSession()): ConversationUiState {
  return conversationReducer(state, {
    type: "send_requested",
    message: { id: "user-1", role: "user", text: "Inspect the project" },
  });
}

test("keeps an observed terminal event authoritative when the command result arrives later", () => {
  let state = beginTurn();
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(1, "turn.started", { turnId: "turn-1" }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "message.delta", {
      turnId: "turn-1",
      itemId: "item-1",
      payload: { delta: "Done." },
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(3, "turn.completed", { turnId: "turn-1" }),
  });
  state = command(
    state,
    "turn.send",
    result(false, {
      error: { code: "command_failed", message: "late response failure" },
    }),
  );

  assert.equal(state.turnStatus, "completed");
  assert.equal(state.turnId, undefined);
  assert.equal(state.messages.at(-1)?.text, "Done.");
  assert.equal(state.messages.at(-1)?.streaming, false);
});

test("records turn timestamps from replayed start and terminal events", () => {
  const startedAt = "2026-12-21T02:00:00.000Z";
  const endedAt = "2026-12-21T02:00:12.500Z";
  let state = beginTurn();
  state = conversationReducer(state, {
    type: "runner_event",
    event: {
      ...event(1, "turn.started", { turnId: "turn-1" }),
      occurredAt: startedAt,
    },
  });
  assert.deepEqual(state.turnTimings, [
    { turnId: "turn-1", firstSeq: 1, startedAt },
  ]);
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "message.delta", {
      turnId: "turn-1",
      itemId: "item-1",
      payload: { delta: "Done." },
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: {
      ...event(3, "turn.completed", { turnId: "turn-1" }),
      occurredAt: endedAt,
    },
  });
  assert.deepEqual(state.turnTimings, [
    {
      turnId: "turn-1",
      firstSeq: 1,
      startedAt,
      terminalSeq: 3,
      endedAt,
      outcome: "completed",
    },
  ]);
});

test("records interrupted, failed and recovered turn end times from events", () => {
  const startedAt = "2026-12-21T02:00:00.000Z";
  const endedAt = "2026-12-21T02:00:12.500Z";
  const terminalCases = [
    { type: "turn.interrupted" as const, outcome: "interrupted" as const },
    { type: "turn.failed" as const, outcome: "failed" as const },
  ];

  for (const [index, terminal] of terminalCases.entries()) {
    let state = beginTurn();
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        ...event(1, "turn.started", { turnId: `turn-${index}` }),
        occurredAt: startedAt,
      },
    });
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        ...event(2, terminal.type, { turnId: `turn-${index}` }),
        occurredAt: endedAt,
      },
    });

    assert.equal(state.turnTimings[0]?.endedAt, endedAt);
    assert.equal(state.turnTimings[0]?.outcome, terminal.outcome);
    assert.equal(state.turnTimings[0]?.terminalSeq, 2);
  }

  let recovered = beginTurn();
  recovered = conversationReducer(recovered, {
    type: "runner_event",
    event: {
      ...event(1, "turn.started", { turnId: "turn-recovered" }),
      occurredAt: startedAt,
    },
  });
  recovered = conversationReducer(recovered, {
    type: "runner_event",
    event: {
      ...event(2, "session.status", {
        payload: { status: "interrupted", reason: "runner_restart" },
      }),
      occurredAt: endedAt,
    },
  });
  assert.equal(recovered.turnTimings[0]?.endedAt, endedAt);
  assert.equal(recovered.turnTimings[0]?.outcome, "interrupted");
});

test("preserves the stop-requested state until Codex sends its terminal event", () => {
  let state = beginTurn();
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(1, "turn.started", { turnId: "turn-1" }),
  });
  state = command(state, "turn.interrupt", result(true));
  assert.equal(state.turnStatus, "interrupt_requested");

  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "turn.interrupted", { turnId: "turn-1" }),
  });
  assert.equal(state.turnStatus, "interrupted");
  assert.equal(state.turnId, undefined);
});

test("ignores duplicate and late terminal events from a previously settled turn", () => {
  let state = beginTurn();
  const started = event(1, "turn.started", { turnId: "turn-1" });
  state = conversationReducer(state, { type: "runner_event", event: started });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "turn.completed", { turnId: "turn-1" }),
  });
  state = beginTurn(state);

  state = conversationReducer(state, {
    type: "runner_event",
    event: event(3, "turn.completed", {
      turnId: "turn-1",
      eventId: "late-completion",
    }),
  });
  assert.equal(state.turnStatus, "starting");

  state = conversationReducer(state, {
    type: "runner_event",
    event: event(4, "turn.started", { turnId: "turn-2" }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(5, "turn.completed", { turnId: "turn-2" }),
  });
  assert.equal(state.turnStatus, "completed");
  assert.deepEqual(state.settledTurnIds, ["turn-1", "turn-2"]);
});

test("does not revive an unbound approval when the next turn starts", () => {
  let state = beginTurn();
  const requested = event(1, "approval.requested", {
    turnId: "turn-2",
    itemId: "item-2",
    payload: {
      approvalId: "approval-2",
      kind: "command",
      status: "requested",
      canAccept: true,
      occurredAt,
      expiresAt: "2026-12-21T02:05:00.000Z",
      command: "printf safe",
      cwd: "/workspace",
    },
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: requested,
  });
  assert.equal(state.approvals.length, 0);
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "turn.started", { turnId: "turn-2" }),
  });
  assert.equal(state.turnId, "turn-2");
  assert.equal(state.approvals.length, 0);
  state = conversationReducer(state, {
    type: "runner_event",
    event: { ...requested, eventId: "bound-request", seq: 3 },
  });
  assert.equal(state.approvals[0]?.approvalId, "approval-2");
});

test("a late session-created event resolves an uncertain create without leaving the composer locked", () => {
  let state = beginTurn(initialConversationState);
  state = command(
    state,
    "session.create",
    result(false, {
      error: { code: "command_failed", message: "response timed out" },
    }),
  );
  assert.equal(state.sessionCreationUnknown, true);
  assert.equal(state.turnStatus, "start_unknown");

  state = conversationReducer(state, {
    type: "runner_event",
    event: event(1, "session.started"),
  });
  assert.equal(state.sessionId, "session-1");
  assert.equal(state.sessionCreationUnknown, false);
  assert.equal(state.turnStatus, "idle");
});

test("an unbound conversation cannot be claimed by an unrelated Runner event", () => {
  const unsolicitedStart = conversationReducer(initialConversationState, {
    type: "runner_event",
    live: true,
    event: event(1, "session.started", {
      sessionId: "foreign",
      threadId: "foreign-thread",
    }),
  });
  assert.equal(unsolicitedStart.sessionId, undefined);
  assert.equal(unsolicitedStart.lastSequence, 0);

  const foreign = conversationReducer(initialConversationState, {
    type: "runner_event",
    live: true,
    event: event(1, "message.created", {
      sessionId: "foreign",
      threadId: "foreign-thread",
      payload: { messageId: "m", role: "assistant", text: "foreign" },
    }),
  });
  assert.equal(foreign.sessionId, undefined);
  assert.equal(foreign.threadId, undefined);
  assert.equal(foreign.lastSequence, 0);
  assert.deepEqual(foreign.messages, []);

  const uncertain = command(
    initialConversationState,
    "session.create",
    result(false, {
      error: { code: "command_failed", message: "response timed out" },
    }),
  );
  const stillUnbound = conversationReducer(uncertain, {
    type: "runner_event",
    live: true,
    event: event(1, "message.created", {
      sessionId: "foreign",
      threadId: "foreign-thread",
      payload: { messageId: "m2", role: "assistant", text: "foreign" },
    }),
  });
  assert.equal(stillUnbound.sessionId, undefined);
  assert.equal(stillUnbound.lastSequence, 0);
  const resolved = conversationReducer(uncertain, {
    type: "runner_event",
    event: event(1, "session.started", {
      sessionId: "selected",
      threadId: "selected-thread",
    }),
  });
  assert.equal(resolved.sessionId, "selected");
  assert.equal(resolved.threadId, "selected-thread");

  const creating = beginTurn(initialConversationState);
  const earlyReceipt = conversationReducer(creating, {
    type: "runner_event",
    live: true,
    event: event(1, "session.started", {
      sessionId: "created",
      threadId: "created-thread",
    }),
  });
  assert.equal(earlyReceipt.sessionId, "created");
  assert.equal(earlyReceipt.threadId, "created-thread");
});

test("a failed session close does not reset the conversation, while a successful close retires late events", () => {
  let state = withSession();
  state = command(
    state,
    "session.close",
    result(false, {
      error: { code: "session_close_failed", message: "still active" },
    }),
  );
  assert.equal(state.sessionId, "session-1");

  state = command(
    state,
    "session.close",
    result(true, { sessionId: "session-1" }),
  );
  assert.equal(state.sessionId, undefined);
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(1, "session.started", {
      sessionId: "session-1",
      eventId: "late-session",
    }),
  });
  assert.equal(state.sessionId, undefined);

  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "session.started", {
      sessionId: "session-2",
      threadId: "thread-2",
    }),
  });
  assert.equal(state.sessionId, "session-2");
  assert.equal(state.threadId, "thread-2");
});

test("deduplicates events and tolerates extra Codex payload fields", () => {
  const first = event(1, "message.delta", {
    turnId: "turn-1",
    itemId: "item-1",
    payload: { delta: "Hello", newSchemaField: { nested: true } },
  });
  let state = beginTurn();
  state = conversationReducer(state, { type: "runner_event", event: first });
  const once = state;
  state = conversationReducer(state, { type: "runner_event", event: first });

  assert.equal(state, once);
  assert.equal(state.messages.at(-1)?.text, "Hello");
});

test("records first and latest assistant message event sequences for timeline projection", () => {
  let state = beginTurn();
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(1, "turn.started", { turnId: "turn-1" }),
  });
  const firstDelta = event(2, "message.delta", {
    turnId: "turn-1",
    itemId: "item-1",
    payload: { delta: "Before tool" },
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: firstDelta,
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(3, "message.delta", {
      turnId: "turn-1",
      itemId: "item-1",
      payload: { delta: " and after" },
    }),
  });
  const assistant = state.messages.find(
    (message) => message.role === "assistant",
  );
  assert.equal(assistant?.firstSeq, 2);
  assert.equal(assistant?.lastSeq, 3);
});

test("projects explicitly public commentary separately from the final assistant message", () => {
  let state = beginTurn();
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(1, "turn.started", { turnId: "turn-1" }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "message.delta", {
      turnId: "turn-1",
      itemId: "commentary-1",
      payload: { delta: "Checking the workspace. ", publicProgress: true },
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(3, "message.delta", {
      turnId: "turn-1",
      itemId: "commentary-1",
      payload: { delta: "Now reading the entry point.", publicProgress: true },
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(4, "message.delta", {
      turnId: "turn-1",
      itemId: "answer-1",
      payload: { delta: "The project starts here." },
    }),
  });

  assert.deepEqual(state.progress, [
    {
      id: JSON.stringify(["public-progress", "turn-1", "commentary-1"]),
      turnId: "turn-1",
      itemId: "commentary-1",
      firstSeq: 2,
      lastSeq: 3,
      text: "Checking the workspace. Now reading the entry point.",
    },
  ]);
  assert.deepEqual(
    state.messages
      .filter((message) => message.role === "assistant")
      .map((message) => message.text),
    ["The project starts here."],
  );
});

test("events from another session do not advance the active replay cursor", () => {
  let state = beginTurn();
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(3, "message.delta", {
      sessionId: "session-other",
      turnId: "turn-other",
      payload: { delta: "other" },
    }),
  });
  assert.equal(state.lastSequence, 0);
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "turn.started", { turnId: "turn-1" }),
  });
  assert.equal(state.lastSequence, 2);
  assert.equal(state.turnStatus, "running");
});

test("restores a saved session transcript from durable message and run events", () => {
  let state = conversationReducer(beginTurn(), {
    type: "runner_event",
    event: event(1, "turn.started", { turnId: "turn-old" }),
  });
  state = conversationReducer(state, {
    type: "command_result",
    commandType: "session.open",
    result: result(true, {
      sessionId: "session-restored",
      threadId: "thread-restored",
      readOnly: true,
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "session.started", {
      sessionId: "session-restored",
      threadId: "thread-restored",
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(3, "message.created", {
      sessionId: "session-restored",
      threadId: "thread-restored",
      payload: {
        messageId: "user-restored",
        role: "user",
        text: "Review this workspace",
      },
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(4, "turn.started", {
      sessionId: "session-restored",
      threadId: "thread-restored",
      turnId: "turn-restored",
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(5, "message.delta", {
      sessionId: "session-restored",
      threadId: "thread-restored",
      turnId: "turn-restored",
      itemId: "item-restored",
      payload: { delta: "The project is ready." },
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(6, "turn.completed", {
      sessionId: "session-restored",
      threadId: "thread-restored",
      turnId: "turn-restored",
    }),
  });

  assert.equal(state.historyReadOnly, true);
  assert.deepEqual(
    state.messages.map(({ role, text }) => [role, text]),
    [
      ["user", "Review this workspace"],
      ["assistant", "The project is ready."],
    ],
  );
  assert.equal(state.turnStatus, "completed");
  assert.equal(state.sessionId, "session-restored");
});

test("restores interrupted sessions without replaying their active turn", () => {
  let state = conversationReducer(initialConversationState, {
    type: "command_result",
    commandType: "session.open",
    result: result(true, {
      sessionId: "session-recovered",
      threadId: "thread-recovered",
      readOnly: true,
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(1, "message.created", {
      sessionId: "session-recovered",
      threadId: "thread-recovered",
      payload: {
        messageId: "user-recovered",
        role: "user",
        text: "Run one change",
      },
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "turn.starting", {
      sessionId: "session-recovered",
      threadId: "thread-recovered",
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(3, "turn.started", {
      sessionId: "session-recovered",
      threadId: "thread-recovered",
      turnId: "turn-recovered",
    }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(4, "session.status", {
      sessionId: "session-recovered",
      threadId: "thread-recovered",
      payload: { status: "interrupted", reason: "runner_restart" },
    }),
  });

  assert.equal(state.turnStatus, "interrupted");
  assert.equal(state.turnId, undefined);
  assert.equal(state.messages[0]?.streaming, undefined);
  assert.equal(state.historyReadOnly, true);
});

test("auth rejection marks the optimistic message as failed and never renders raw diagnostics", () => {
  const state = command(
    beginTurn(),
    "turn.send",
    result(false, {
      error: { code: "codex_auth_required", message: "private-auth-detail" },
    }),
  );
  assert.equal(state.error, "authRequired");
  assert.equal(state.messages.at(-1)?.delivery, "failed");
  assert.equal(state.turnStatus, "idle");
  assert.doesNotMatch(JSON.stringify(state), /private-auth-detail/);
});

test("a new Runner starts with an independent sequence, without replaying an uncertain turn", () => {
  let state = conversationReducer(beginTurn(), {
    type: "command_transport_failed",
    commandType: "turn.send",
    message: "sendUnknown",
  });
  assert.equal(state.messages.at(-1)?.delivery, "unknown");
  state = conversationReducer(state, { type: "runner_changed" });
  assert.equal(state.messages.length, 0);
  assert.equal(state.sessionId, undefined);
  assert.equal(state.lastSequence, 0);
});

test("keeps a Codex approval pending until the authoritative resolved event", () => {
  let state = beginTurn();
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(1, "turn.started", { turnId: "turn-1" }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "approval.requested", {
      turnId: "turn-1",
      itemId: "item-1",
      payload: {
        approvalId: "approval-1",
        kind: "command",
        status: "requested",
        canAccept: true,
        occurredAt,
        expiresAt: "2026-12-21T02:05:00.000Z",
        command: "printf safe",
        cwd: "/workspace",
      },
    }),
  });
  assert.equal(state.approvals[0]?.status, "requested");

  state = conversationReducer(state, {
    type: "approval_response_requested",
    approvalId: "approval-1",
    decision: "accept",
  });
  assert.equal(state.approvals[0]?.responseState, "sending");
  assert.equal(state.approvals[0]?.status, "requested");

  state = conversationReducer(state, {
    type: "runner_event",
    event: event(3, "approval.resolved", {
      turnId: "turn-1",
      itemId: "item-1",
      payload: {
        approvalId: "approval-1",
        kind: "command",
        status: "responded",
        canAccept: true,
        occurredAt,
        expiresAt: "2026-12-21T02:05:00.000Z",
        decision: "accept",
      },
    }),
  });
  assert.equal(state.approvals[0]?.status, "responded");
  assert.equal(state.approvals[0]?.decision, "accept");
  assert.equal(state.approvals[0]?.responseState, "idle");
});

test("duplicate approval requests cannot revive a decision or replace the current turn", () => {
  let state = beginTurn();
  const emit = (type: CoraxEventType, turnId: string, status?: string) => {
    state = conversationReducer(state, {
      type: "runner_event",
      event: event(state.lastSequence + 1, type, {
        turnId,
        itemId: "item",
        payload: status
          ? {
              kind: "command",
              status,
              approvalId: "a",
              canAccept: false,
              occurredAt,
              expiresAt: occurredAt,
            }
          : {},
      }),
    });
  };
  emit("turn.started", "first");
  emit("approval.requested", "first", "requested");
  state = conversationReducer(state, {
    type: "approval_response_requested",
    approvalId: "a",
    decision: "cancel",
  });
  emit("approval.requested", "first", "requested");
  assert.equal(state.approvals[0]?.responseState, "sending");
  emit("turn.interrupted", "first");
  emit("turn.started", "second");
  emit("approval.resolved", "second", "expired");
  assert.equal(state.approvals[0]?.status, "requested");
  emit("approval.resolved", "first", "cancelled");
  assert.equal(state.approvals[0]?.status, "cancelled");
  emit("approval.requested", "first", "requested");
  emit("approval.resolved", "first", "expired");
  assert.equal(state.approvals[0]?.status, "cancelled");
  assert.equal(state.turnId, "second");
  assert.equal(state.lastSequence, 9);
});

test("does not turn an approval transport failure into a decline", () => {
  let state = beginTurn();
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(1, "turn.started", { turnId: "turn-1" }),
  });
  state = conversationReducer(state, {
    type: "runner_event",
    event: event(2, "approval.requested", {
      turnId: "turn-1",
      itemId: "item-1",
      payload: {
        approvalId: "approval-1",
        kind: "file_change",
        status: "requested",
        canAccept: false,
        occurredAt,
        expiresAt: "2026-12-21T02:05:00.000Z",
      },
    }),
  });
  state = conversationReducer(state, {
    type: "approval_response_requested",
    approvalId: "approval-1",
    decision: "decline",
  });
  state = conversationReducer(state, {
    type: "approval_response_transport_failed",
    approvalId: "approval-1",
    message: "approvalResponseUnknown",
  });
  assert.equal(state.approvals[0]?.status, "requested");
  assert.equal(state.approvals[0]?.decision, "decline");
  assert.equal(state.approvals[0]?.responseState, "unknown");
});

test("reopening A after B restores settled turns without reviving historical Runner errors", () => {
  let state = initialConversationState;
  for (const id of ["A", "B", "A"]) {
    const values = { sessionId: id, threadId: `thread-${id}` };
    state = command(
      state,
      "session.open",
      result(true, { ...values, readOnly: true }),
    );
    for (const item of [
      event(1, "turn.started", { ...values, turnId: id }),
      event(2, "message.delta", {
        ...values,
        turnId: id,
        payload: { delta: id },
      }),
      event(3, "turn.completed", { ...values, turnId: id }),
      event(4, "runner.exited", {
        ...values,
        payload: { code: "codex_process_exited" },
      }),
    ]) {
      state = conversationReducer(state, { type: "runner_event", event: item });
    }
    assert.deepEqual(
      state.messages.map((message) => message.text),
      [id],
    );
    assert.equal(state.turnStatus, "completed");
    assert.equal(state.error, undefined);
  }
});
