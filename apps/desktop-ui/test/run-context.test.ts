import assert from "node:assert/strict";
import test from "node:test";
import {
  contextOrder,
  contextSources,
  type ContextAudit,
  type CoraxEvent,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import { historySummary } from "../src/app/history-summary.js";

function audit(historyThroughSeq: number): ContextAudit {
  return {
    version: 1,
    bytes: 180,
    tokenEstimate: 45,
    historyThroughSeq,
    fragments: contextOrder.map((source) => ({
      ...contextSources[source],
      source,
      bytes: source === "request" ? 10 : 0,
      state: source === "request" ? "included" : "empty",
      truncated: false,
      redacted: false,
      persistBody: false,
    })),
  };
}

test("replay keeps each audit with its run, including interrupted recovery and legacy turns", () => {
  let state = initialConversationState;
  let seq = 0;
  function replay(
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    turnId?: string,
    threadId = "thread",
  ) {
    seq++;
    const event: CoraxEvent = {
      version: 1,
      seq,
      type,
      eventId: `e-${seq}`,
      sessionId: "session",
      threadId,
      turnId,
      itemId: type === "message.delta" ? "same-item" : undefined,
      payload,
      occurredAt: "2026-12-23T00:00:00Z",
    };
    state = conversationReducer(state, { type: "runner_event", event });
  }
  replay("turn.starting", { context: audit(0) });
  replay("turn.started", {}, "one");
  replay("message.delta", { delta: "first" }, "one");
  replay("turn.completed", {}, "one");
  replay("turn.starting", { context: audit(3) });
  replay("turn.starting", { context: audit(999) }, undefined, "wrong-thread");
  replay("turn.started", {}, "two");
  replay("message.delta", { delta: "second" }, "two");
  replay("session.status", { status: "interrupted", reason: "runner_restart" });
  replay("turn.started", {}, "legacy");
  replay("turn.failed", {}, "legacy");
  assert.equal(state.context, undefined);
  assert.deepEqual(
    state.runs.map((run) => run.context?.historyThroughSeq),
    [undefined, 3, 0],
  );
  assert.deepEqual(
    state.messages.map((message) => message.text),
    ["first", "second"],
  );
  assert.doesNotMatch(
    historySummary(state),
    /historyThroughSeq|provenance|first|second/,
  );
});
