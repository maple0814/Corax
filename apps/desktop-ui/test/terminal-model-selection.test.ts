import assert from "node:assert/strict";
import test from "node:test";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import type { CoraxEvent } from "@corax/protocol";

test("completion, interruption and failure retain the current native model for local continuation", () => {
  for (const type of [
    "turn.completed",
    "turn.interrupted",
    "turn.failed",
  ] as const) {
    const before = {
      ...initialConversationState,
      continuation: "local" as const,
      sessionId: "local",
      threadId: "logical",
      turnId: "B-turn",
      turnStatus: "running" as const,
      main: "codex",
      lastNativeSelection: { id: "A" },
    };
    const event: CoraxEvent = {
      version: 1,
      eventId: type,
      seq: 2,
      sessionId: "local",
      threadId: "logical",
      turnId: "B-turn",
      type,
      occurredAt: "2026-12-25T00:00:00Z",
      payload: {
        main: "codex",
        nativeSelection: { id: "B", effort: "high", serviceTier: "priority" },
      },
    };
    const state = conversationReducer(before, { type: "runner_event", event });
    assert.deepEqual(state.lastNativeSelection, { id: "B", effort: "high" });
    assert.equal(state.turnId, undefined);
    for (const stale of [
      {
        ...event,
        eventId: "late-A",
        seq: 3,
        turnId: "B-turn",
        payload: { nativeSelection: { id: "A" } },
      },
      {
        ...event,
        eventId: "foreign",
        seq: 3,
        sessionId: "other",
        payload: { nativeSelection: { id: "A" } },
      },
    ])
      assert.deepEqual(
        conversationReducer(state, { type: "runner_event", event: stale })
          .lastNativeSelection,
        state.lastNativeSelection,
      );
    assert.deepEqual(
      conversationReducer(before, {
        type: "runner_event",
        event: {
          ...event,
          payload: { nativeSelection: { id: "B", effort: "unverified" } },
        },
      }).lastNativeSelection,
      { id: "A" },
    );
  }
});

const ids = { sessionId: "local", threadId: "logical" };
const local = {
  ...initialConversationState,
  ...ids,
  continuation: "local",
} as const;
const previous = { id: "A", effort: "medium" } as const;
const accepted = { id: "B", effort: "high" } as const;
const start = {
  source: "native",
  main: "codex",
  status: "running",
  messageId: "second",
  nativeThread: "carrier-B",
  nativeSelection: { ...accepted, serviceTier: "priority" },
};
const restart = { status: "interrupted", reason: "runner_restart" };
function replay(
  state: ConversationUiState,
  type: CoraxEvent["type"],
  payload: CoraxEvent["payload"],
  turnId?: string,
  scope = ids,
) {
  const seq = state.lastSequence + 1;
  return conversationReducer(state, {
    type: "runner_event",
    event: {
      version: 1,
      eventId: `e-${seq}`,
      seq,
      ...scope,
      turnId,
      occurredAt: "2026-12-26T00:00:00Z",
      type,
      payload,
      itemId: type === "message.delta" ? "partial" : undefined,
    },
  });
}

for (const firstTurn of [true, false])
  test(`local restart follows the accepted model without a terminal (${firstTurn ? "first turn" : "model switch"})`, () => {
    const first = replay(
      local,
      "turn.started",
      {
        ...start,
        messageId: "first",
        nativeThread: "carrier-A",
        nativeSelection: previous,
      },
      "turn-A",
    );
    const done = replay(
      first,
      "turn.completed",
      { main: "codex", nativeSelection: previous },
      "turn-A",
    );
    let state: ConversationUiState = firstTurn ? local : done;
    state = replay(state, "message.created", {
      messageId: "second",
      text: "continue",
    });
    state = replay(state, "turn.starting", { status: "starting" });
    state = replay(state, "turn.started", start, "turn-B");
    state = replay(
      state,
      "turn.started",
      { ...start, nativeSelection: previous },
      "turn-B",
    );
    state = replay(
      state,
      "message.delta",
      { delta: "partial answer" },
      "turn-B",
    );
    state = replay(state, "session.status", restart);
    assert.deepEqual(state.lastNativeSelection, accepted);
    assert.equal(state.turnStatus, "interrupted");
    assert.equal(state.turnId, undefined);
    assert.equal(state.messages.at(-1)?.text, "partial answer");
    assert.equal(state.messages.at(-1)?.streaming, false);
    assert.equal(state.instances?.at(-1)?.state, "unknown");
    assert.equal(state.instances?.at(-1)?.nativeReceipt?.end, undefined);
    const late = replay(
      state,
      "turn.completed",
      { main: "codex", nativeSelection: previous },
      "turn-B",
    );
    assert.deepEqual(late.lastNativeSelection, accepted);
    assert.equal(late.turnStatus, "interrupted");
    assert.equal(late.runs.length, state.runs.length);
  });

test("restart never guesses a selection from an intent, foreign start, compact or unconfirmed handoff", () => {
  const before = { ...local, main: "codex", lastNativeSelection: previous };
  const pending = replay(before, "turn.starting", { status: "starting" });
  const remote = "remote:11111111-1111-1111-1111-111111111111:reader";
  for (const current of [
    pending,
    replay(pending, "turn.started", start, "B", { ...ids, sessionId: "other" }),
    replay(pending, "turn.started", start, "B", { ...ids, threadId: "other" }),
    replay(
      { ...pending, main: remote },
      "turn.started",
      { ...start, handoff: "a".repeat(64), throughSeq: 1 },
      "B",
    ),
    replay({ ...pending, continuation: "resume" }, "turn.started", start, "B"),
    ...[
      { source: "api", main: remote },
      { nativeMode: "compact" },
      { nativeSelection: { id: remote } },
      { nativeSelection: { id: "B", effort: "invalid" } },
      { nativeThread: undefined },
      { nativeSelection: undefined },
    ].map((patch) =>
      replay(pending, "turn.started", { ...start, ...patch }, "B"),
    ),
  ]) {
    const restored = replay(current, "session.status", restart);
    assert.deepEqual(restored.lastNativeSelection, previous);
    assert.equal(restored.main, current.main);
  }
});
