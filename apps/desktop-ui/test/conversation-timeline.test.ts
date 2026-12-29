import assert from "node:assert/strict";
import test from "node:test";
import type {
  ConversationActivity,
  ConversationMessage,
  ConversationProgress,
  ConversationTurnTiming,
} from "../src/app/conversation-state.js";
import { conversationTimeline } from "../src/features/conversation/timeline.js";

function message(
  id: string,
  role: ConversationMessage["role"],
  replyTurnId?: string,
): ConversationMessage {
  return { id, role, text: id, replyTurnId };
}

function command(
  id: string,
  turnId: string,
  itemId: string,
  firstSeq: number,
): ConversationActivity {
  return {
    id,
    label: "approvalCommandText",
    occurredAt: new Date(firstSeq * 1000).toISOString(),
    detail: "working",
    execution: {
      turnId,
      itemId,
      firstSeq,
      statusSeq: firstSeq,
      tool: {
        kind: "command",
        status: "running",
        command: `command-${itemId}`,
        exitCode: null,
        truncated: false,
      },
      output: "",
      truncated: false,
    },
  };
}

test("timeline groups adjacent tools within a turn while retaining each item", () => {
  const rows = conversationTimeline(
    [message("user", "user"), message("answer", "assistant", "turn-1")],
    [
      command("first", "turn-1", "item-1", 2),
      command("second", "turn-1", "item-2", 4),
    ],
  );
  assert.deepEqual(
    rows.map((row) => row.kind),
    ["message", "activityGroup", "message"],
  );
  const group = rows[1];
  assert.equal(group?.kind, "activityGroup");
  assert.deepEqual(
    group?.kind === "activityGroup"
      ? group.activities.map((activity) => activity.execution?.itemId)
      : [],
    ["item-1", "item-2"],
  );
});

test("activities without an assistant delta remain visible at the end of the live transcript", () => {
  const rows = conversationTimeline(
    [message("user", "user")],
    [command("first", "active-turn", "item-1", 8)],
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[1]?.kind, "activityGroup");
});

test("one tool item is emitted once for multiple assistant items in its turn", () => {
  const rows = conversationTimeline(
    [
      message("user", "user"),
      message("commentary-item", "assistant", "turn-1"),
      message("answer-item", "assistant", "turn-1"),
    ],
    [command("first", "turn-1", "item-1", 2)],
  );
  const group = rows.find((row) => row.kind === "activityGroup");
  assert.equal(group?.kind, "activityGroup");
  assert.equal(
    group?.kind === "activityGroup" ? group.activities.length : 0,
    1,
  );
});

test("recorded sequence interleaves assistant fragments and independent tool items", () => {
  const rows = conversationTimeline(
    [
      { ...message("user", "user"), firstSeq: 1 },
      {
        ...message("progress-fragment", "assistant", "turn-1"),
        firstSeq: 3,
      },
      {
        ...message("answer-fragment", "assistant", "turn-1"),
        firstSeq: 6,
      },
    ],
    [
      command("first", "turn-1", "item-1", 2),
      command("second", "turn-1", "item-2", 5),
    ],
  );
  assert.deepEqual(
    rows.map((row) => row.key),
    [
      "user",
      "activity-group:turn-1:first",
      "progress-fragment",
      "activity-group:turn-1:second",
      "answer-fragment",
    ],
  );
});

test("public progress is placed beside tool activity in recorded event order", () => {
  const progress: ConversationProgress = {
    id: "progress-1",
    turnId: "turn-1",
    itemId: "commentary-1",
    firstSeq: 3,
    lastSeq: 4,
    text: "Reading the entry point.",
  };
  const rows = conversationTimeline(
    [
      { ...message("user", "user"), firstSeq: 1 },
      {
        ...message("answer", "assistant", "turn-1"),
        firstSeq: 6,
      },
    ],
    [command("tool", "turn-1", "item-1", 5)],
    [progress],
  );
  assert.deepEqual(
    rows.map((row) => row.kind),
    ["message", "progress", "activityGroup", "message"],
  );
  const progressRow = rows[1];
  assert.equal(
    progressRow?.kind === "progress" ? progressRow.progress.text : undefined,
    "Reading the entry point.",
  );
  const activityRow = rows[2];
  assert.equal(
    activityRow?.kind === "activityGroup" ? activityRow.activities.length : 0,
    1,
  );
});

test("work groups stop at messages, public progress and turn boundaries", () => {
  const progress: ConversationProgress = {
    id: "progress-1",
    turnId: "turn-1",
    itemId: "commentary-1",
    firstSeq: 3,
    lastSeq: 3,
    text: "Working",
  };
  const rows = conversationTimeline(
    [
      { ...message("user", "user"), firstSeq: 1 },
      { ...message("assistant-1", "assistant", "turn-1"), firstSeq: 6 },
      { ...message("assistant-2", "assistant", "turn-2"), firstSeq: 11 },
    ],
    [
      command("first", "turn-1", "item-1", 2),
      command("second", "turn-1", "item-2", 4),
      command("third", "turn-2", "item-3", 8),
      command("fourth", "turn-2", "item-4", 12),
    ],
    [progress],
  );
  assert.deepEqual(
    rows.map((row) => row.kind),
    [
      "message",
      "activityGroup",
      "progress",
      "activityGroup",
      "message",
      "activityGroup",
      "message",
      "activityGroup",
    ],
  );
  assert.deepEqual(
    rows
      .filter((row) => row.kind === "activityGroup")
      .map((row) => row.kind === "activityGroup" && row.activities.length),
    [1, 1, 1, 1],
  );
});

test("turn work owns its progress and tools while keeping the final answer visible", () => {
  const progress: ConversationProgress = {
    id: "progress-1",
    turnId: "turn-1",
    itemId: "commentary-1",
    firstSeq: 3,
    lastSeq: 3,
    text: "Reading the entry point.",
  };
  const timing: ConversationTurnTiming = {
    turnId: "turn-1",
    firstSeq: 2,
    startedAt: "2026-12-21T02:00:00.000Z",
    terminalSeq: 6,
    endedAt: "2026-12-21T02:00:12.000Z",
    outcome: "completed",
  };
  const rows = conversationTimeline(
    [
      { ...message("user", "user"), firstSeq: 1 },
      { ...message("answer", "assistant", "turn-1"), firstSeq: 6 },
    ],
    [command("tool", "turn-1", "item-1", 4)],
    [progress],
    [timing],
  );

  assert.deepEqual(
    rows.map((row) => row.kind),
    ["message", "turnWork", "message"],
  );
  const work = rows[1];
  assert.equal(work?.kind, "turnWork");
  assert.deepEqual(
    work?.kind === "turnWork" ? work.details.map((row) => row.kind) : [],
    ["progress", "activityGroup"],
  );
  assert.equal(
    rows[2]?.kind === "message" ? rows[2].message.id : undefined,
    "answer",
  );
});

test("turn work does not absorb progress or tools outside the recorded turn", () => {
  const timing: ConversationTurnTiming = {
    turnId: "turn-1",
    firstSeq: 2,
    startedAt: "2026-12-21T02:00:00.000Z",
    terminalSeq: 4,
    endedAt: "2026-12-21T02:00:12.000Z",
    outcome: "completed",
  };
  const progress: ConversationProgress = {
    id: "progress-1",
    turnId: "turn-1",
    itemId: "commentary-1",
    firstSeq: 5,
    lastSeq: 5,
    text: "Late progress.",
  };
  const rows = conversationTimeline(
    [{ ...message("user", "user"), firstSeq: 1 }],
    [command("late-tool", "turn-1", "item-1", 6)],
    [progress],
    [timing],
  );

  assert.deepEqual(
    rows.map((row) => row.kind),
    ["message", "turnWork", "progress", "activityGroup"],
  );
  const work = rows[1];
  assert.equal(work?.kind === "turnWork" ? work.details.length : -1, 0);
});

test("terminal work hides completed details when detail rows are hidden", () => {
  const timing: ConversationTurnTiming = {
    turnId: "turn-1",
    firstSeq: 2,
    terminalSeq: 5,
    startedAt: "2026-12-28T02:00:00.000Z",
    endedAt: "2026-12-28T02:00:12.000Z",
    outcome: "completed",
  };
  const rows = conversationTimeline(
    [{ ...message("user", "user"), firstSeq: 1 }],
    [command("tool", "turn-1", "item-1", 3)],
    [],
    [timing],
    true,
  );

  const work = rows.find((row) => row.kind === "turnWork");
  assert.equal(work?.kind, "turnWork");
  assert.deepEqual(work?.kind === "turnWork" ? work.details : [], []);
});

test("terminal work hides only completed details and keeps unresolved details visible", () => {
  for (const outcome of ["failed", "interrupted", undefined] as const) {
    const timing: ConversationTurnTiming = {
      turnId: `turn-${outcome ?? "unknown"}`,
      firstSeq: 2,
      terminalSeq: 5,
      startedAt: "2026-12-28T02:00:00.000Z",
      ...(outcome === undefined ? {} : { outcome }),
    };
    const rows = conversationTimeline(
      [{ ...message("user", "user"), firstSeq: 1 }],
      [command("tool", timing.turnId, "item-1", 3)],
      [],
      [timing],
      true,
    );
    const work = rows.find((row) => row.kind === "turnWork");

    assert.equal(work?.kind, "turnWork", `expected work row for ${outcome}`);
    assert.deepEqual(
      work?.kind === "turnWork"
        ? work.details.map((detail) => detail.kind)
        : [],
      ["activityGroup"],
      `expected details to remain visible for ${outcome}`,
    );
  }
});
