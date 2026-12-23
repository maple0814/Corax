import assert from "node:assert/strict";
import test from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import { historySummary } from "../src/app/history-summary.js";

const command = {
  kind: "command",
  command: "private-command",
  status: "running",
  truncated: false,
  exitCode: null,
};
function event(
  seq: number,
  payload: Record<string, unknown>,
  opts: Partial<CoraxEvent> = {},
): CoraxEvent {
  return {
    version: 1,
    eventId: `id-${seq}`,
    seq,
    type: "activity.updated",
    sessionId: "s",
    threadId: "thread",
    turnId: "turn",
    itemId: "item",
    occurredAt: new Date().toISOString(),
    payload,
    ...opts,
  };
}
function replay(events: CoraxEvent[]) {
  return events.reduce(
    (state, value) =>
      conversationReducer(state, { type: "runner_event", event: value }),
    initialConversationState,
  );
}

test("activity replay merges per turn and item, ignores wrong routes and keeps unconfirmed results distinct", () => {
  const output = event(3, {
    kind: "output",
    delta: "private-output",
    truncated: true,
  });
  const state = replay([
    event(1, {}, { type: "turn.started" }),
    event(2, command),
    output,
    output,
    event(4, command, { threadId: "wrong" }),
    event(5, command, { turnId: "wrong" }),
    event(6, { ...command, status: "failed", exitCode: 3 }),
    event(7, {}, { type: "turn.completed" }),
    event(8, command),
    event(9, {}, { type: "turn.started", turnId: "next" }),
    event(
      10,
      {
        kind: "file",
        status: "running",
        changes: [{ path: "private-file", operation: "add" }],
        truncated: false,
      },
      { turnId: "next" },
    ),
    event(11, {}, { type: "turn.interrupted", turnId: "next" }),
  ]);
  const rows = state.activities.filter((row) => row.execution);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]?.detail, "turnStateUnknown");
  assert.equal(rows[1]?.detail, "activityFailed");
  assert.equal(rows[1]?.execution?.output, "private-output");
  assert.ok(rows[1]?.execution?.truncated);
  assert.equal(state.turnStatus, "interrupted");
  assert.doesNotMatch(historySummary(state), /private-/);
});

test("a flood of generic notifications preserves active command output in a bounded drawer", () => {
  const state = replay([
    event(1, {}, { type: "turn.started" }),
    event(2, command),
    ...Array.from({ length: 100 }, (_, i) =>
      event(i + 3, {}, { type: "codex.notification" }),
    ),
    event(103, { kind: "output", delta: "result", truncated: false }),
    event(104, { ...command, status: "completed", exitCode: 0 }),
    event(105, {}, { type: "turn.completed" }),
  ]);
  assert.equal(state.activities.length, 64);
  assert.equal(
    state.activities.find((row) => row.execution)?.execution?.output,
    "result",
  );
});
