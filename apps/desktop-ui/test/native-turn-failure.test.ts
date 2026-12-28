import assert from "node:assert/strict";
import test from "node:test";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import { translate } from "../src/i18n/index.js";

test("failed Codex turn explains the cause in both languages without an arbitrary diagnostic", () => {
  const labels = new Set<string>();
  for (const code of [
    "codex_turn_connection",
    "codex_turn_stream_open",
    "codex_turn_stream_lost",
    "codex_turn_limit",
    "codex_turn_overloaded",
    "codex_turn_request",
    "codex_turn_internal",
    "codex_auth_required",
  ]) {
    const state = conversationReducer(
      {
        ...initialConversationState,
        sessionId: "A",
        threadId: "T",
        turnStatus: "running",
        turnId: "one",
      },
      {
        type: "runner_event",
        event: {
          version: 1,
          seq: 1,
          eventId: "e",
          sessionId: "A",
          threadId: "T",
          turnId: "one",
          occurredAt: "2026-12-24T08:00:00Z",
          type: "turn.failed",
          payload: {
            status: "failed",
            main: "codex",
            code,
            message: "PRIVATE_DETAIL",
          },
        },
      },
    );
    assert.equal(state.turnStatus, "failed");
    assert(state.error);
    assert.notEqual(state.error, "commandFailed");
    assert.doesNotMatch(JSON.stringify(state), /PRIVATE_DETAIL/);
    for (const lang of ["zh-CN", "en-US"] as const) {
      const text = translate(lang, state.error);
      assert(text && !text.includes(code));
      labels.add(text);
    }
  }
  assert.equal(labels.size, 16);
});

test("read-only history retains a localized turn failure in activity without a fresh live error", () => {
  for (const [code, expected] of [
    ["codex_turn_connection", "codex_turn_connection"],
    ["codex_auth_required", "authRequired"],
    ["codex_turn_PRIVATE", "seeMessageForDetails"],
    ["codex_turn_failed", "seeMessageForDetails"],
  ] as const) {
    const state = conversationReducer(
      {
        ...initialConversationState,
        historyReadOnly: true,
        sessionId: "A",
        threadId: "T",
        turnStatus: "running",
        turnId: "one",
      },
      {
        type: "runner_event",
        event: {
          version: 1,
          seq: 1,
          eventId: "fail",
          sessionId: "A",
          threadId: "T",
          turnId: "one",
          occurredAt: "2026-12-24T08:00:00Z",
          type: "turn.failed",
          payload: {
            status: "failed",
            main: "codex",
            code,
            message: "PRIVATE_DETAIL",
          },
        },
      },
    );
    assert.equal(state.error, undefined);
    assert.equal(state.activities.at(-1)?.detail, expected);
    assert.doesNotMatch(JSON.stringify(state), /PRIVATE/);
  }
});
