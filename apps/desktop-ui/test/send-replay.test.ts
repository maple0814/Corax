import test from "node:test";
import { transcriptKey } from "../src/features/conversation/imported-messages.js";
import assert from "node:assert/strict";
import { isCoraxEvent, type CoraxEvent } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";

test("replayed delivery status stays with its own message and a late start resolves uncertainty", () => {
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: "s",
    threadId: "t",
  };
  let seq = 0;
  function apply(
    type: CoraxEvent["type"],
    payload: Record<string, unknown>,
    turnId?: string,
  ) {
    const event: CoraxEvent = {
      version: 1,
      seq: ++seq,
      eventId: "event-" + seq,
      sessionId: "s",
      threadId: "t",
      occurredAt: new Date().toISOString(),
      type,
      payload,
      turnId,
    };
    assert(isCoraxEvent(event));
    state = conversationReducer(state, { type: "runner_event", event });
    return event;
  }
  apply("message.created", { role: "user", messageId: "a", text: "first" });
  const rejection = apply("session.status", {
    reason: "turn_rejected",
    status: "idle",
    messageId: "a",
    code: "turn_rejected",
  });
  for (const fields of [
    { messageId: " bad id" },
    { status: "running" },
    { code: "unknown" },
    { source: "raw" },
  ])
    assert(
      !isCoraxEvent({
        ...rejection,
        payload: { ...rejection.payload, ...fields },
      }),
    );
  apply("message.created", { role: "user", messageId: "b", text: "second" });
  apply("session.status", {
    reason: "turn_start_uncertain",
    status: "start_unknown",
    messageId: "b",
  });
  assert.deepEqual(
    state.messages.map((m) => m.delivery),
    ["failed", "unknown"],
  );
  apply(
    "turn.started",
    { status: "running", source: "native", messageId: "b" },
    "confirmed",
  );
  assert.deepEqual(
    state.messages.map((m) => m.delivery),
    ["failed", undefined],
  );
  assert.equal(state.turnStatus, "running");
});

test("only the matching start clears the delivery warning; a later timeout cannot replace a real failure", () => {
  const waiting: ConversationUiState = {
    ...initialConversationState,
    sessionId: "s",
    threadId: "t",
    turnStatus: "start_unknown",
    error: "sendUnknown",
    messages: [{ role: "user", id: "m", text: "draft", delivery: "unknown" }],
  };
  const event: CoraxEvent = {
    version: 1,
    type: "turn.started",
    eventId: "started",
    turnId: "turn",
    threadId: "t",
    sessionId: "s",
    seq: 1,
    occurredAt: new Date().toISOString(),
    payload: { messageId: "m", status: "running", source: "native" },
  };
  const start = (state: ConversationUiState, eventValue = event) =>
    conversationReducer(state, { type: "runner_event", event: eventValue });
  for (const wrong of [
    { sessionId: "other" },
    { threadId: "other" },
    { payload: { ...event.payload, messageId: "other" } },
  ]) {
    const mismatched = start(waiting, { ...event, ...wrong });
    assert.equal(mismatched.turnStatus, "start_unknown");
    assert.equal(mismatched.turnId, undefined);
    assert.equal(mismatched.error, "sendUnknown");
    assert.equal(mismatched.confirmedMessageId, undefined);
    assert.equal(mismatched.messages[0].delivery, "unknown");
  }
  assert.equal(
    start({ ...waiting, error: "authRequired" }).error,
    "authRequired",
  );
  const stale = start(waiting, {
    ...event,
    turnId: "old",
    payload: { ...event.payload, messageId: "old-id" },
  });
  const staleDone = start(stale, {
    ...event,
    type: "turn.completed",
    eventId: "stale-done",
    turnId: "old",
    seq: 2,
    payload: { main: "codex" },
  });
  assert.equal(staleDone.turnStatus, "start_unknown");
  assert.equal(staleDone.main, undefined);
  assert.equal(
    start(staleDone, { ...event, eventId: "next-start", seq: 3 })
      .confirmedMessageId,
    "m",
  );
  const running = start(waiting);
  assert.equal(running.error, undefined);
  assert.equal(running.confirmedMessageId, "m");
  const failed = start(running, {
    ...event,
    type: "turn.failed",
    eventId: "failed",
    seq: 2,
    payload: { code: "codex_auth_required" },
  });
  for (const code of [
    "turn_start_uncertain",
    "turn_state_unknown",
    "turn_active",
    "command_failed",
  ]) {
    const next = conversationReducer(failed, {
      type: "command_result",
      commandType: "turn.send",
      result: {
        version: 1,
        kind: "result",
        requestId: "r",
        ok: false,
        error: { code, message: "fixture" },
      },
    });
    assert.equal(next.error, "authRequired");
    assert.equal(next.turnStatus, "failed");
  }
  assert.equal(
    conversationReducer(failed, {
      type: "command_transport_failed",
      commandType: "turn.send",
      message: "sendUnknown",
    }).error,
    "authRequired",
  );
});

function replay(
  state: ConversationUiState,
  seq: number,
  type: CoraxEvent["type"],
  payload: CoraxEvent["payload"],
  other: Partial<CoraxEvent> = {},
) {
  const event: CoraxEvent = {
    version: 1,
    type,
    seq,
    eventId: "event-" + seq,
    sessionId: "s",
    threadId: "t",
    occurredAt: new Date().toISOString(),
    payload,
    ...other,
  };
  assert(isCoraxEvent(event));
  return conversationReducer(state, { type: "runner_event", event });
}

const base = { ...initialConversationState, sessionId: "s", threadId: "t" };
const question = { role: "user", text: "same question" };
const increment = {
  head: "external",
  truncated: false,
  messages: [question, { role: "assistant", text: "recorded answer" }],
};

test("a local restart before the start receipt warns only on the persisted attempt", () => {
  const local = { ...base, continuation: "local" as const };
  const restart = { status: "interrupted", reason: "runner_restart" };
  const created = replay(local, 1, "message.created", {
    ...question,
    messageId: "event-3:0",
  });
  const starting = replay(created, 2, "turn.starting", { status: "starting" });
  const synced = replay(starting, 3, "history.imported", increment);
  const restored = replay(synced, 4, "session.status", restart);
  assert.equal(restored.turnStatus, "interrupted");
  assert.deepEqual(
    restored.messages.map((m) => m.delivery),
    ["unknown", undefined, undefined],
  );
  assert.equal(restored.confirmedMessageId, undefined);
  assert.equal(restored.instances?.length ?? 0, 0);
  const next = replay(restored, 5, "message.created", {
    ...question,
    messageId: "next",
  });
  const confirmed = replay(
    next,
    6,
    "turn.started",
    {
      status: "running",
      source: "native",
      messageId: "next",
    },
    { turnId: "new" },
  );
  const interrupted = replay(confirmed, 7, "session.status", restart);
  assert.deepEqual(
    interrupted.messages.map((m) => m.delivery),
    ["unknown", undefined, undefined, undefined],
  );
  assert.equal(interrupted.confirmedMessageId, "next");
  for (const scope of [
    { sessionId: "other" },
    { threadId: "other" },
    { threadId: undefined },
    { turnId: "other" },
    { itemId: "other" },
  ])
    assert.equal(
      replay(synced, 4, "session.status", restart, scope).messages[0].delivery,
      undefined,
    );
  for (const before of [
    created,
    { ...starting, continuation: "resume" as const },
    { ...starting, turnId: "started" },
  ])
    assert.equal(
      replay(before, 4, "session.status", restart).messages[0].delivery,
      undefined,
    );
  const rejected = replay(starting, 3, "session.status", {
    status: "idle",
    reason: "turn_rejected",
    code: "turn_rejected",
    messageId: "event-3:0",
  });
  assert.equal(
    replay(rejected, 4, "session.status", restart).messages[0].delivery,
    "failed",
  );
  const optimistic = conversationReducer(local, {
    type: "send_requested",
    message: { role: "user", text: "draft", id: "draft" },
  });
  const orphan = replay(optimistic, 1, "turn.starting", { status: "starting" });
  assert.equal(
    replay(orphan, 2, "session.status", restart).messages[0].delivery,
    undefined,
  );
});

test("a synced exchange neither acknowledges nor hides an uncertain send, including on replay", () => {
  const created = replay(base, 1, "message.created", {
    ...question,
    messageId: "local",
  });
  const pending = replay(created, 2, "session.status", {
    status: "start_unknown",
    reason: "turn_start_uncertain",
    messageId: "local",
  });
  for (const other of [{ sessionId: "other" }, { threadId: "other" }])
    assert.equal(
      replay(pending, 3, "history.imported", increment, other),
      pending,
    );
  const synced = replay(pending, 3, "history.imported", increment);
  assert.equal(replay(synced, 3, "history.imported", increment), synced);
  assert.deepEqual(
    synced.messages.map((m) => [m.text, m.imported, m.delivery]),
    [
      [question.text, undefined, "unknown"],
      [question.text, true, undefined],
      ["recorded answer", true, undefined],
    ],
  );
  assert.equal(synced.confirmedMessageId, undefined);
  const compacted = replay(synced, 4, "history.imported", {
    head: "maintenance",
    truncated: true,
    messages: [],
  });
  assert.equal(compacted.importTruncated, true);
  assert.deepEqual(compacted.messages, synced.messages);
  const start = { status: "running", source: "native" };
  const unrelated = replay(
    compacted,
    5,
    "turn.started",
    { ...start, messageId: "event-3:0" },
    { turnId: "unrelated" },
  );
  assert.equal(unrelated.turnStatus, "start_unknown");
  assert.equal(unrelated.confirmedMessageId, undefined);
  const legacy = replay(compacted, 5, "turn.started", start, {
    turnId: "legacy",
  });
  assert.equal(legacy.messages[0].delivery, "unknown");
  assert.equal(legacy.confirmedMessageId, undefined);
  const late = replay(
    unrelated,
    6,
    "turn.started",
    { ...start, messageId: "local" },
    { turnId: "late" },
  );
  assert.equal(late.confirmedMessageId, "local");
  assert.equal(late.messages[0].delivery, undefined);
  assert.deepEqual(late.messages.slice(1), synced.messages.slice(1));
  const next = replay(compacted, 5, "message.created", {
    ...question,
    messageId: "new",
  });
  const started = replay(
    next,
    6,
    "turn.started",
    { ...start, messageId: "new" },
    { turnId: "new-turn" },
  );
  assert.equal(started.confirmedMessageId, "new");
  assert.deepEqual(started.messages.slice(0, 3), synced.messages);
  assert.equal(started.messages[3].imported, undefined);
});

test("a history fragment cannot receive delivery or compaction status when its display ID is reused", () => {
  const synced = replay(base, 1, "history.imported", {
    ...increment,
    messages: [{ role: "user", text: "/compact" }],
  });
  const messageId = "event-1:0";
  const orphan = replay(
    synced,
    2,
    "turn.started",
    {
      status: "running",
      source: "native",
      main: "codex",
      nativeThread: "external",
      messageId,
      nativeMode: "compact",
    },
    { turnId: "compaction" },
  );
  assert.equal(orphan.confirmedMessageId, undefined);
  assert.deepEqual(orphan.messages, synced.messages);
  const local = replay(synced, 2, "message.created", {
    ...question,
    messageId,
  });
  const rejected = replay(local, 3, "session.status", {
    reason: "turn_rejected",
    status: "idle",
    messageId,
    code: "turn_rejected",
  });
  assert.equal(new Set(rejected.messages.map(transcriptKey)).size, 2);
  assert.deepEqual(rejected.messages[0], synced.messages[0]);
  assert.equal(rejected.messages[1].delivery, "failed");
  assert.equal(rejected.messages[1].text, question.text);
});

test("partial replies use the owning turn's outcome, never a stop request or another group's result", () => {
  const history = replay(base, 1, "history.imported", increment);
  const started = replay(
    history,
    2,
    "turn.started",
    { status: "running", source: "native" },
    { turnId: "one" },
  );
  const first = replay(
    started,
    3,
    "message.delta",
    { delta: "recorded answer" },
    { turnId: "one", itemId: "a" },
  );
  const second = replay(
    first,
    4,
    "message.delta",
    { delta: "unfinished" },
    { turnId: "one", itemId: "b" },
  );
  const requested = replay(
    second,
    5,
    "turn.interrupt_requested",
    { requested: true },
    { turnId: "one" },
  );
  const disconnected = conversationReducer(requested, {
    type: "command_transport_failed",
    commandType: "turn.interrupt",
    message: "sendUnknown",
  });
  assert.equal(disconnected.messages.at(-1)?.streaming, true);
  assert(!disconnected.messages.some((m) => m.incomplete));
  for (const wrong of [
    { turnId: "two" },
    { sessionId: "other" },
    { threadId: "other" },
  ]) {
    const foreign = replay(
      disconnected,
      6,
      "turn.interrupted",
      { status: "interrupted" },
      { turnId: "one", ...wrong },
    );
    assert.deepEqual(foreign.messages, disconnected.messages);
  }
  const restart = { status: "interrupted", reason: "runner_restart" };
  for (const wrong of [
    { threadId: undefined },
    { turnId: "one" },
    { itemId: "b" },
  ])
    assert(
      !replay(disconnected, 6, "session.status", restart, wrong).messages.some(
        (m) => m.incomplete,
      ),
    );
  for (const [kind, payload, label] of [
    ["turn.interrupted", { status: "interrupted" }, "replyStopped"],
    ["turn.failed", { code: "codex_auth_required" }, "replyFailed"],
    ["session.status", restart, "replyUnconfirmed"],
    ["turn.completed", { status: "completed" }, undefined],
  ] as const) {
    const result = replay(
      disconnected,
      6,
      kind,
      payload,
      kind === "session.status" ? {} : { turnId: "one" },
    );
    assert.deepEqual(
      result.messages.map((m) => m.incomplete),
      [undefined, undefined, label, label],
    );
    assert.deepEqual(
      result.messages.map((m) => m.text),
      second.messages.map((m) => m.text),
    );
    assert(!result.messages.some((m) => m.streaming));
    const late = replay(
      result,
      7,
      "turn.completed",
      { status: "completed" },
      { turnId: "one" },
    );
    const next = replay(
      late,
      8,
      "turn.started",
      { status: "running", source: "native" },
      { turnId: "two" },
    );
    const answer = replay(
      next,
      9,
      "message.delta",
      { delta: "finished" },
      { turnId: "two", itemId: "a" },
    );
    const complete = replay(
      answer,
      10,
      "turn.completed",
      { status: "completed" },
      { turnId: "two" },
    );
    assert.deepEqual(complete.messages.slice(0, -1), result.messages);
    assert.equal(complete.messages.at(-1)?.incomplete, undefined);
  }
});
