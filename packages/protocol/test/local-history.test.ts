import assert from "node:assert/strict";
import test from "node:test";
import {
  isCoraxCommand,
  isCoraxCommandResultEnvelope,
  normalizeSessionTitle,
} from "../src/index.js";

const cursor = { updatedAt: "2026-12-25T00:00:00.000Z", id: "local-004" };
test("an off-page summary belongs only to its exact local open receipt", () => {
  const openedSession = {
    ...cursor,
    createdAt: cursor.updatedAt,
    threadId: "thread-004",
    workspace: "/fixture",
    status: "idle",
  };
  const receipt = {
    version: 1,
    kind: "result",
    ok: true,
    requestId: "open-fixture",
    sessionId: cursor.id,
    threadId: openedSession.threadId,
    status: openedSession.status,
    continuation: "local",
    readOnly: false,
  };
  assert(isCoraxCommandResultEnvelope(receipt));
  assert(isCoraxCommandResultEnvelope({ ...receipt, openedSession }));
  for (const change of [
    { id: "unrelated" },
    { threadId: "other" },
    { status: "running" },
    { workspace: "" },
    { createdAt: "bad" },
    { updatedAt: null },
    { text: "not a public summary" },
  ])
    assert(
      !isCoraxCommandResultEnvelope({
        ...receipt,
        openedSession: { ...openedSession, ...change },
      }),
    );
  for (const change of [
    { continuation: "live" },
    { status: undefined },
    { turnId: "extra" },
    { sessions: [openedSession] },
    { events: [], replayComplete: true, nextSeq: 0 },
  ])
    assert(
      !isCoraxCommandResultEnvelope({ ...receipt, openedSession, ...change }),
    );
});

test("local close requires both the history source and a logical thread; legacy close stays valid", () => {
  const old = { type: "session.close", sessionId: "group" };
  const local = { ...old, historySource: "corax", threadId: "stream" };
  assert(isCoraxCommand(old));
  assert(isCoraxCommand(local));
  for (const invalid of [
    { ...old, historySource: "corax" },
    { ...old, threadId: "stream" },
    { ...local, historySource: "native" },
    { ...local, sessionId: "" },
    { ...local, threadId: "" },
    { ...local, threadId: "a".repeat(129) },
    { ...local, extra: "field" },
  ])
    assert(!isCoraxCommand(invalid));
});

test("local history commands validate source and bounded seek cursors", () => {
  const commands = [
    { type: "session.create" },
    { type: "session.open", sessionId: "local-004" },
    { type: "session.replay", sessionId: "local-004", lastSeq: 0 },
    { type: "turn.send", sessionId: "local-004", text: "continue" },
    { type: "agent.handoff", sessionId: "local-004", target: "codex" },
  ];
  for (const command of commands) {
    assert(
      isCoraxCommand({ ...command, historySource: "corax" }),
      command.type,
    );
    assert(
      !isCoraxCommand({ ...command, historySource: "external" }),
      command.type,
    );
  }
  for (const limit of [1, 5, 20, 100])
    assert(
      isCoraxCommand({ type: "session.list", page: { limit, before: cursor } }),
    );
  for (const page of [
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { limit: "5" },
    { limit: 5, before: { ...cursor, updatedAt: "2026-02-31T00:00:00.000Z" } },
    { limit: 5, before: { ...cursor, id: "" } },
    { limit: 5, before: { ...cursor, extra: true } },
  ])
    assert(!isCoraxCommand({ type: "session.list", page }));
});

test("session titles are bounded display metadata and are explicitly negotiated", () => {
  const title = "分析项目可用性差距";
  assert.equal(
    normalizeSessionTitle("  分析\r\n项目\u202e可用性差距  "),
    "分析 项目 可用性差距",
  );
  assert.equal(normalizeSessionTitle("😀".repeat(81)).length, 160);
  assert(isCoraxCommand({ type: "session.list", includeTitles: true }));
  assert(
    isCoraxCommand({
      type: "session.list",
      page: { limit: 5 },
      includeTitles: true,
    }),
  );
  assert(!isCoraxCommand({ type: "session.list", includeTitles: false }));
  assert(
    isCoraxCommand({
      type: "session.rename",
      sessionId: "local-004",
      title,
    }),
  );
  for (const value of [
    { title: "  invalid  " },
    { title: "\u202eunsafe" },
    { title: "" },
    { title: "x".repeat(161) },
  ])
    assert(
      !isCoraxCommand({
        type: "session.rename",
        sessionId: "local-004",
        ...value,
      }),
    );
  const result = {
    version: 1,
    kind: "result",
    requestId: "rename-fixture",
    ok: true,
    sessionId: "local-004",
    sessionTitle: title,
  };
  assert(isCoraxCommandResultEnvelope(result));
  assert(!isCoraxCommandResultEnvelope({ ...result, sessionTitle: "\u202e" }));
});

test("a history next cursor must identify the last verified session in the page", () => {
  const value = {
    version: 1,
    kind: "result",
    requestId: "page-fixture",
    ok: true,
    sessions: [
      {
        id: cursor.id,
        threadId: "logical-004",
        workspace: "/fixture",
        status: "idle",
        createdAt: cursor.updatedAt,
        updatedAt: cursor.updatedAt,
      },
    ],
    nextSessionCursor: cursor,
  };
  assert(isCoraxCommandResultEnvelope(value));
  assert(!isCoraxCommandResultEnvelope({ ...value, sessions: [] }));
  assert(
    !isCoraxCommandResultEnvelope({
      ...value,
      nextSessionCursor: { ...cursor, id: "other" },
    }),
  );
  assert(
    !isCoraxCommandResultEnvelope({
      ...value,
      nextSessionCursor: { ...cursor, updatedAt: "2026-12-24T00:00:00.000Z" },
    }),
  );
});
