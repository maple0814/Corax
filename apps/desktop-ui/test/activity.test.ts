import assert from "node:assert/strict";
import test from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import { historySummary } from "../src/app/history-summary.js";
import { nativeFlow } from "../src/features/workbench/native-flow.js";
import { nativeReportFixture } from "./native-report-fixture.js";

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
  assert.equal(state.toolCallCount, 2);
  assert.equal(rows[0]?.detail, "turnStateUnknown");
  assert.equal(rows[1]?.detail, "activityFailed");
  assert.equal(rows[1]?.execution?.output, "private-output");
  assert.ok(rows[1]?.execution?.truncated);
  assert.equal(state.turnStatus, "interrupted");
  assert.doesNotMatch(historySummary(state), /private-/);
});

test("native MCP completion updates its running row with Computer Use status", () => {
  const state = replay([
    event(1, {}, { type: "turn.started" }),
    event(2, { kind: "mcp_tool", status: "running" }),
    event(3, {
      kind: "computer_use",
      status: "completed",
      appName: "Editor",
    }),
    event(4, {
      kind: "computer_use",
      status: "completed",
      appName: "Editor",
    }),
  ]);
  const rows = state.activities.filter((row) => row.execution);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.label, "computerUseActivity");
  assert.equal(rows[0]?.execution?.tool.kind, "computer_use");
  assert.doesNotMatch(
    JSON.stringify(rows),
    /argument|result|screenshot|metadata/,
  );
});

test("counts recorded API tool items without a native instance receipt", () => {
  const state = replay([
    event(
      1,
      { source: "api", model: "service/snapshot-1" },
      {
        type: "turn.started",
      },
    ),
    event(2, command),
    event(3, { ...command, status: "completed" }),
  ]);
  assert.equal(state.toolCallCount, 1);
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

test("native turns keep receipt order and the observed parent, not a later turn, foreign worker or API", () => {
  const native = { source: "native", nativeThread: "root", model: "same" };
  const child = (
    seq: number,
    thread: string,
    turn: string,
    parent: string,
    status = "running",
  ) =>
    event(
      seq,
      {
        version: 1,
        kind: "child",
        model: "same",
        nativeThread: thread,
        nativeTurn: turn,
        parent,
        status,
      },
      { type: "agent.observed", itemId: undefined },
    );
  const live = [
    event(1, { ...native, nativeMode: "plan" }, { type: "turn.started" }),
    child(2, "a", "a1", "root"),
    event(3, command),
    child(4, "b", "b1", "a"),
    child(5, "a", "a1", "root", "completed"),
    child(6, "a", "a2", "root"),
    child(7, "c", "c1", "unseen"),
    event(
      8,
      { ...command, status: "completed", exitCode: 0 },
      { sessionId: "foreign" },
    ),
  ];
  const state = replay(live);
  const before = nativeFlow(state, false).runs[0];
  assert.deepEqual(
    before.steps.map((x) => x.seq),
    [2, 3, 4, 6, 7],
  );
  const tool = before.steps[1];
  assert(tool.kind === "tool" && tool.activity.detail === "turnStateUnknown");
  assert.equal(state.activities.find((x) => x.execution)?.detail, "working");
  const all = [
    ...live,
    event(9, { ...command, status: "failed", exitCode: 4 }),
    child(10, "b", "b1", "a", "completed"),
    event(11, {}, { type: "turn.interrupted" }),
    event(
      12,
      { source: "api", model: "same" },
      { type: "turn.started", turnId: "api" },
    ),
    event(13, command, { turnId: "api" }),
    event(14, {}, { type: "turn.completed", turnId: "api" }),
    event(15, native, { type: "turn.started", turnId: "new" }),
    event(
      16,
      { kind: "file", status: "declined", changes: [], truncated: false },
      { turnId: "new" },
    ),
    event(17, {}, { type: "turn.completed", turnId: "new" }),
  ];
  const result = replay(all);
  const { runs, detached } = nativeFlow(result, true);
  assert.equal(detached.length, 0);
  assert.deepEqual(
    runs.map((x) => x.main.turn),
    ["new", "turn"],
  );
  assert.deepEqual(runs[1].main.nativeReceipt, {
    start: 1,
    end: 11,
    plan: true,
  });
  assert.deepEqual(
    runs[1].steps
      .filter((x) => x.kind === "child")
      .map((x) => [
        x.parentSeq,
        x.instance.nativeReceipt.end,
        x.instance.state,
      ]),
    [
      [1, 5, "completed"],
      [2, 10, "completed"],
      [1, undefined, "unknown"],
      [undefined, undefined, "unknown"],
    ],
  );
  const old = runs[1].steps[1];
  assert(
    old.kind === "tool" &&
      old.seq === 3 &&
      old.last === 9 &&
      old.activity.detail === "activityFailed",
  );
  const latest = runs[0].steps;
  assert(
    latest.length === 1 &&
      latest[0].kind === "tool" &&
      latest[0].activity.detail === "activityDeclined",
  );
  assert.deepEqual(nativeFlow(replay(all.flatMap((x) => [x, x])), true), {
    runs,
    detached,
  });
  const clipped = nativeFlow(
    {
      ...result,
      instances: result.instances?.filter((x) => x.turn !== "turn"),
    },
    true,
  );
  assert.equal(clipped.detached.length, 4);
  assert.equal(clipped.runs.length, 1);
  assert.equal(clipped.runs[0].steps.length, 1);
  assert(!result.plans && !result.facts && !result.workflows);
});

test("native reports keep a turn count and limit notice after all its tool details leave the drawer", () => {
  const { before, after } = nativeReportFixture();
  const run = nativeFlow(before, false).runs[0];
  assert.equal(run.steps.length, 32);
  assert.equal(run.main.observedTools, 32);
  assert.equal(run.main.activityLimited, true);
  assert.equal(run.steps[0].seq, 2);
  assert.equal(after.activities.length, 64);
  assert.equal(after.implementations?.length, 1);
  assert.deepEqual(after.implementations, before.implementations);
  const later = nativeFlow(after, false).runs;
  assert.equal(later.length, 3);
  assert.equal(later[2].steps.length, 0);
  assert.equal(later[2].main.observedTools, 32);
  assert(
    later[2].main.activityLimited &&
      !later[1].main.activityLimited &&
      !later[0].main.activityLimited,
  );
  assert.doesNotMatch(
    JSON.stringify(after.instances),
    /first-only|later-only|verify.test/,
  );
});
