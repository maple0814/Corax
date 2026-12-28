import test from "node:test";
import assert from "node:assert/strict";
import { isCoraxEvent, type CoraxEvent } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
const payload = {
  status: "idle",
  reason: "history_rebuilt",
  summary: "prior",
  digest: "a".repeat(64),
  throughSeq: 4,
  generation: 2,
};
const event: CoraxEvent = {
  version: 1,
  eventId: "record",
  seq: 5,
  type: "session.status",
  sessionId: "A",
  threadId: "stream",
  occurredAt: "2026-12-23T00:00:00.000Z",
  payload,
};
test("legacy rebuilds are replayable; partial, malformed and extra binding fields are rejected", () => {
  assert(isCoraxEvent(event));
  const binding = { nativeId: "n", instanceId: "codex:test" };
  assert(isCoraxEvent({ ...event, payload: { ...payload, ...binding } }));
  for (const fields of [
    { nativeId: "n" },
    { instanceId: "x" },
    { ...binding, nativeId: "bad id" },
    { ...binding, raw: "extra" },
    { generation: 1 },
    { throughSeq: -1 },
    { digest: "wrong" },
  ])
    assert(!isCoraxEvent({ ...event, payload: { ...payload, ...fields } }));
});
test("rebuild timestamp persists through the next turn, never follows another group, and restores on replay", () => {
  let state = initialConversationState;
  for (const sessionId of ["A", "B", "A"]) {
    state = conversationReducer(state, {
      type: "command_result",
      commandType: "session.open",
      result: {
        version: 1,
        kind: "result",
        requestId: "open",
        ok: true,
        sessionId,
        threadId: "stream",
        continuation: "resume",
        readOnly: false,
      },
    });
    assert.equal(state.rebuiltAt, undefined);
    state = conversationReducer(state, { type: "runner_event", event });
    if (sessionId === "B") {
      assert.equal(state.rebuiltAt, undefined);
      continue;
    }
    for (const type of ["turn.started", "turn.completed"] as const) {
      state = conversationReducer(state, {
        type: "runner_event",
        event: {
          ...event,
          type,
          eventId: type,
          seq: type === "turn.started" ? 6 : 7,
          turnId: "next",
          payload: {},
        },
      });
      assert.equal(state.rebuiltAt, event.occurredAt);
    }
  }
  assert.equal(
    conversationReducer(state, { type: "reset" }).rebuiltAt,
    undefined,
  );
});

test("only confirmed invalidation of the active group unlocks the preview; first native turn is a distinct recovery", () => {
  const sending = conversationReducer(
    {
      ...initialConversationState,
      sessionId: "A",
      threadId: "stream",
      continuation: "resume",
    },
    {
      type: "send_requested",
      message: { id: "draft", role: "user", text: "continue" },
    },
  );
  for (const code of [
    "native_invalid",
    "rebuild_required",
    "native_unknown",
    "native_busy",
    "session_scope_mismatch",
    "rebuild_native_first",
  ]) {
    for (const sessionId of ["A", "B", undefined]) {
      const state = conversationReducer(sending, {
        type: "command_result",
        commandType: "turn.send",
        result: {
          version: 1,
          kind: "result",
          requestId: "send",
          sessionId,
          ok: false,
          error: { code, message: "failed" },
        },
      });
      const confirmed =
        sessionId === "A" &&
        ["native_invalid", "rebuild_required"].includes(code);
      assert.equal(state.continuation, confirmed ? "rebuild" : "resume");
      assert.equal(state.historyReadOnly, confirmed);
      assert.equal(state.messages.at(-1)?.delivery, "failed");
      assert.equal(state.sessionId, "A");
      if (code === "rebuild_native_first")
        assert.equal(state.error, "nativeFirstTurn");
    }
  }
});
