import {
  runRows,
  differentOutputs,
  runTarget,
  resolveRun,
} from "../src/features/workbench/run-rows.js";
import { instanceModel } from "../src/features/workbench/instance-label.js";
import test from "node:test";
import assert from "node:assert/strict";
import type { AgentProfile } from "@corax/protocol";
import {
  initialConversationState,
  type ConversationUiState,
  type ConversationApproval,
} from "../src/app/conversation-state.js";
import { liveItems } from "../src/features/inbox/items.js";

test("inbox only counts actionable native decisions; a replay, uncertain receipt, expired request or old turn never becomes pending", () => {
  const now = Date.now();
  const profile: AgentProfile = {
    version: 1,
    runtime: "codex",
    instanceId: "codex:fixture",
    runtimeVersion: "0.177.4",
    capabilities: ["approvals"],
  };
  const approval: ConversationApproval = {
    approvalId: "approval-1",
    turnId: "current",
    itemId: "tool",
    kind: "command",
    status: "requested",
    responseState: "idle",
    canAccept: true,
    occurredAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 60000).toISOString(),
  };
  const c: ConversationUiState = {
    ...initialConversationState,
    sessionId: "group",
    threadId: "logical",
    turnId: "current",
    turnStatus: "running",
    approvals: [
      approval,
      { ...approval, approvalId: "past", turnId: "other" },
      { ...approval, approvalId: "uncertain", responseState: "unknown" },
      {
        ...approval,
        approvalId: "expired",
        expiresAt: new Date(now).toISOString(),
      },
    ],
    userInputs: [
      {
        turnId: "current",
        itemId: "choice",
        inputId: "input-1",
        status: "pending",
        questions: [
          {
            id: "q",
            header: "Select",
            question: "A or B",
            isOther: true,
            options: [],
          },
        ],
      },
    ],
  };
  assert.deepEqual(
    liveItems(c, true, profile, now).map((i) => i.ref),
    ["input-1", "approval-1"],
  );
  assert.deepEqual(
    liveItems(c, true, profile, now + 60000).map((i) => i.ref),
    ["input-1"],
  );
  assert.deepEqual(
    liveItems(c, true, undefined, now).map((i) => i.ref),
    ["input-1"],
  );
  assert.deepEqual(liveItems(c, false, profile), []);
  assert.deepEqual(
    liveItems({ ...c, historyReadOnly: true }, true, profile),
    [],
  );
  assert.deepEqual(
    liveItems({ ...c, turnStatus: "completed" }, true, profile),
    [],
  );
  assert.deepEqual(
    liveItems({ ...c, settledTurnIds: ["current"] }, true, profile),
    [],
  );
  assert.deepEqual(
    liveItems(
      {
        ...c,
        approvals: [{ ...approval, status: "responded" }],
        userInputs: [{ ...c.userInputs[0], status: "answered" }],
      },
      true,
      profile,
    ),
    [],
  );
});

test("same names and turn IDs route pending work to the exact project, offline rows stay unknown", () => {
  const time = new Date().toISOString();
  const row = (key: string, ready = true) => ({
    key,
    ready,
    path: key + "/corax",
    selectedId: "session",
    selectedThread: "thread",
    instances: [
      {
        role: "main",
        state: "running",
        turn: "turn",
        start: time,
        updated: time,
        key: "main:turn",
        firstSeq: 42,
        recipient: {
          source: "api",
          agent: "codex",
          stationName: key,
          model: "gpt-5.4",
        },
      },
    ],
    inbox: {
      items: [],
      live: [
        {
          kind: "approval",
          id: "session",
          thread: "thread",
          turn: key === "A" ? "old" : "turn",
          ref: key + "-request",
        },
      ],
    },
  });
  const projects = {
    active: "A",
    rows: [row("A"), row("B"), row("C", false)],
  } as unknown as Parameters<typeof runRows>[0];
  assert.deepEqual(
    runRows(projects, false).map((r) => r.status),
    ["running"],
  );
  const rows = runRows(projects, true);
  const selected = rows[0];
  const target = runTarget(selected.row, selected.instance);
  assert.ok(target);
  assert.equal(resolveRun(target, selected.row), selected.instance);
  assert.equal(resolveRun(target, projects.rows[0]), undefined);
  for (const stale of [
    { path: "new" },
    { thread: "old" },
    { session: "other" },
    { firstSeq: 41 },
    { instance: "main:old" },
  ])
    assert.equal(resolveRun({ ...target, ...stale }, selected.row), undefined);
  assert.equal(
    resolveRun(target, { ...selected.row, ready: false }),
    undefined,
  );
  assert.equal(rows[0].action?.ref, "B-request");
  assert.equal(instanceModel(rows[0].instance), "Codex · gpt-5.4 · B");
  assert.equal(rows.find((item) => item.row.key === "C")?.status, "unknown");
});

test("worktree differences require distinct checkout identities and confirmed receipts", () => {
  const row = (
    identity: string,
    sha256: string,
    repository = "repo",
    state = "created",
  ) => ({
    instance: {
      worktree: { identity, repository },
      files: [{ state, file: "result.txt", sha256 }],
    },
  });
  const check = (...values: ReturnType<typeof row>[]) =>
    differentOutputs(values as unknown as ReturnType<typeof runRows>);
  const a = row("a", "one"),
    b = row("b", "two");
  assert.equal(check(a, b).size, 2);
  assert.equal(check(a, row("a", "two")).size, 0);
  assert.equal(check(a, row("b", "two", "other")).size, 0);
  assert.equal(check(a, row("b", "one")).size, 0);
  assert.equal(check(a, row("b", "two", "repo", "intent")).size, 0);
});

test("other conversations contribute recorded runs once, without exposing live controls", () => {
  const time = new Date().toISOString();
  const session = {
    id: "other",
    threadId: "logical",
    workspace: "D:/one",
    boardRun: {
      version: 1,
      firstSeq: 7,
      turn: "turn",
      model: "gpt-5.4",
      main: "remote:11111111-1111-1111-1111-111111111111:gpt-5.4#codex",
      stationName: "B",
      start: time,
      updated: time,
      state: "completed",
    },
  };
  const row = {
    key: "one",
    path: "D:/one",
    ready: true,
    selectedId: "active",
    selectedThread: "thread",
    sessions: [
      session,
      { ...session, id: "active" },
      { ...session, id: "old", marks: { archived: true } },
      { ...session, id: "wrong", workspace: "D:/two" },
    ],
    inbox: {
      items: [
        {
          id: session.id,
          thread: session.threadId,
          kind: "review",
          ref: "revision",
        },
      ],
    },
  };
  const projects = { active: "one", rows: [row] } as unknown as Parameters<
    typeof runRows
  >[0];
  const rows = runRows(projects, true);
  assert.equal(rows.length, 1);
  const item = rows[0];
  assert.equal(item.status, "pending");
  assert.equal(item.action?.ref, "revision");
  assert.equal(instanceModel(item.instance), "Codex · gpt-5.4 · B");
  assert.equal(runTarget(item.row, item.instance), undefined);
  row.inbox.items = [];
  assert.equal(runRows(projects, true)[0].status, "ended");
  row.ready = false;
  assert.equal(runRows(projects, true)[0].status, "unknown");
  row.selectedId = session.id;
  row.selectedThread = session.threadId;
  assert.ok(runRows(projects, true).every((x) => x.session?.id !== session.id));
});
