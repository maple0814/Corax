import assert from "node:assert/strict";
import { test } from "node:test";
import {
  inputWindow,
  isObservation,
  isUsage,
  type Observation,
} from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { AgentObserver, decodeUsage } from "../src/server/agent-observer.js";
import { createContextSnapshot } from "../src/context/context-snapshot.js";
import type { Session } from "../src/server/session-state.js";
import { childSpawnSource } from "./fixtures/child-spawn.js";
const usage = (i: number, window?: number) => ({
  last: { inputTokens: i, reasoningOutputTokens: 444 },
  total: { totalTokens: 10000 + i },
  modelContextWindow: window,
});
test("three concurrent instances keep 100 samples each; stale totals, forged parents and reasoning are discarded", () => {
  const scope = { sessionId: "s", threadId: "main", workspace: "/fixture" };
  const s: Session = {
    id: "s",
    threadId: "main",
    workspace: scope.workspace,
    activeTurnId: "t",
    status: "running",
    contextSnapshot: createContextSnapshot(scope),
  };
  const rows: Observation[] = [];
  const observer = new AgentObserver(new Map([["s", s]]), (_type, _s, p) => {
    assert(isObservation(p));
    rows.push(p);
  });
  for (const [id, parentThreadId, depth] of [
    ["a", "main", 1],
    ["b", "a", 2],
    ["forged", "no-parent", 1],
  ] as const) {
    observer.accept({
      method: "thread/started",
      params: {
        thread: {
          id,
          parentThreadId,
          cwd: scope.workspace,
          model: "same",
          source: childSpawnSource(parentThreadId, depth),
        },
      },
    });
    observer.accept({
      method: "turn/started",
      params: { threadId: id, turn: { id } },
    });
  }
  for (let i = 1; i <= 100; i++)
    for (const [n, threadId] of ["a", "main", "b", "forged"].entries()) {
      for (const j of [i, i - 1])
        observer.accept({
          method: "thread/tokenUsage/updated",
          params: {
            threadId,
            turnId: n === 1 ? "t" : threadId,
            tokenUsage: usage(j + n * 100, 1000 * (n + 1)),
          },
        });
    }
  assert.equal(rows.filter((r) => r.kind === "child").length, 2);
  for (const [i, id] of ["a", "main", "b"].entries()) {
    const samples = rows.filter(
      (r) => r.nativeThread === id && r.kind === "usage",
    );
    assert.equal(samples.length, 100);
    const last = samples.at(-1);
    assert(last?.kind === "usage");
    assert.equal(last.usage.input, 100 * (i + 1));
    assert.equal(inputWindow(last.usage)?.percent, 10);
  }
  assert(!JSON.stringify(rows).includes("reasoning"));
  assert.equal(inputWindow(decodeUsage(usage(300))), undefined);
  assert.equal(decodeUsage(usage(-1)), undefined);
  assert(!isUsage({ input: 4, total: 3, window: null }));
});
test("decodeUsage keeps reported output and cumulative cache totals", () => {
  const decoded = decodeUsage({
    last: {
      inputTokens: 80,
      cachedInputTokens: 70,
      outputTokens: 12,
    },
    total: {
      inputTokens: 100,
      cachedInputTokens: 90,
      outputTokens: 20,
      totalTokens: 120,
    },
    modelContextWindow: 256,
  });
  assert.deepEqual(decoded, {
    input: 80,
    total: 120,
    window: 256,
    output: 12,
    cachedInput: 70,
    cumulativeInput: 100,
    cumulativeOutput: 20,
    cumulativeCachedInput: 90,
  });
});
test("SQLite replay retains the compression boundary without stale or private content", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "send", {
    type: "turn.send",
    text: "hello",
    sessionId,
  });
  const params = { threadId, turnId, tokenUsage: usage(100, 400) };
  f.codex.emitNotification("thread/tokenUsage/updated", params);
  f.codex.emitNotification("thread/compacted", { threadId, turnId });
  f.codex.emitNotification("thread/tokenUsage/updated", params);
  const end = waitForMessage(
    f.socket,
    (m) => (m.event as { type: string })?.type === "turn.completed",
  );
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  await end;
  const rows = store
    .listEvents(sessionId, 0)
    .events.filter((e) => e.type === "agent.observed");
  assert.deepEqual(
    rows.map((e) => e.payload.kind),
    ["usage", "compacted"],
  );
  assert(rows.every((e) => e.turnId === turnId));
});

test("SQLite distinguishes missing observations, a measured zero, absent limits and inconsistent native limits across compaction", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "send", {
    type: "turn.send",
    sessionId,
    text: "observe",
  });
  assert(turnId);
  const sample = (tokenUsage: unknown) =>
    f.codex.emitNotification("thread/tokenUsage/updated", {
      threadId,
      turnId,
      tokenUsage,
    });
  const events = () =>
    store
      .listEvents(sessionId, 0)
      .events.filter((e) => e.type === "agent.observed");
  for (const invalid of [
    null,
    {},
    { ...usage(1), last: null },
    { ...usage(2), total: null },
    { ...usage(3), last: { inputTokens: null } },
    usage(4, 0),
  ])
    sample(invalid);
  assert.deepEqual(events(), []);
  sample({ ...usage(0, 100), total: { totalTokens: 0 } });
  sample(usage(42));
  sample({ ...usage(43), modelContextWindow: null });
  sample(usage(101, 100));
  f.codex.emitNotification("thread/compacted", { threadId, turnId });
  sample(usage(99, 100));
  sample(null);
  sample(usage(101, 100));
  sample(usage(102, 200));
  const rows = events();
  assert.deepEqual(
    rows.map(({ payload }) => payload.usage ?? payload.kind),
    [
      { input: 0, total: 0, window: 100 },
      { input: 42, total: 10042, window: null },
      { input: 43, total: 10043, window: null },
      { input: 101, total: 10101, window: 100 },
      "compacted",
      { input: 102, total: 10102, window: 200 },
    ],
  );
  assert(rows.every((e) => e.turnId === turnId && isObservation(e.payload)));
  assert.doesNotMatch(JSON.stringify(rows), /reasoningOutputTokens/);
});

test("late compaction items do not invalidate a newer reading in SQLite or expose their IDs", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "send", {
    type: "turn.send",
    text: "hello",
    sessionId,
  });
  assert(turnId);
  const compact = (id: unknown) =>
    f.codex.emitNotification("item/completed", {
      threadId,
      turnId,
      item: { type: "contextCompaction", id },
    });
  const sample = (n: number) =>
    f.codex.emitNotification("thread/tokenUsage/updated", {
      threadId,
      turnId,
      tokenUsage: usage(n, 400),
    });
  sample(100);
  compact("private-first");
  compact("private-next");
  sample(200);
  compact("private-first");
  compact("private-next");
  compact({});
  compact("x".repeat(129));
  const replay = () =>
    store
      .listEvents(sessionId, 0)
      .events.filter((e) => e.type === "agent.observed");
  assert.deepEqual(
    replay().map((e) => e.payload.kind),
    ["usage", "compacted", "usage"],
  );
  compact("private-third");
  sample(300);
  compact("private-third");
  const rows = replay();
  assert.deepEqual(
    rows.map((e) => e.payload.kind),
    ["usage", "compacted", "usage", "compacted", "usage"],
  );
  assert.equal((rows.at(-1)?.payload.usage as { input: number }).input, 300);
  assert.doesNotMatch(JSON.stringify(rows), /private-/);
});

test("compaction item keys are bounded independently by native thread and turn", () => {
  const scope = { sessionId: "s", threadId: "main", workspace: "/fixture" };
  const s: Session = {
    ...scope,
    id: "s",
    status: "running",
    activeTurnId: "one",
    contextSnapshot: createContextSnapshot(scope),
  };
  const boundary: string[] = [];
  const observer = new AgentObserver(new Map([[s.id, s]]), (_, __, p) => {
    if (p.kind === "compacted")
      boundary.push(String(p.nativeThread) + ":" + String(p.nativeTurn));
  });
  const compact = (id: string, threadId = "main", turnId = s.activeTurnId) =>
    observer.accept({
      method: "item/completed",
      params: { threadId, turnId, item: { id, type: "contextCompaction" } },
    });
  for (let i = 0; i < 65; i++) compact(`c${i}`);
  observer.accept({
    method: "thread/tokenUsage/updated",
    params: { threadId: "main", turnId: "one", tokenUsage: usage(200) },
  });
  compact("c1");
  compact("c64");
  assert.deepEqual(boundary, ["main:one"]);
  observer.accept({
    method: "thread/started",
    params: {
      thread: {
        id: "child",
        parentThreadId: "main",
        cwd: s.workspace,
        source: childSpawnSource("main"),
      },
    },
  });
  observer.accept({
    method: "turn/started",
    params: { threadId: "child", turnId: "one" },
  });
  compact("c64", "child");
  compact("c0");
  s.activeTurnId = "two";
  compact("c64");
  assert.deepEqual(boundary, ["main:one", "child:one", "main:one", "main:two"]);
});

test("a reused child thread commits distinct turns without a second thread start or stale resurrection", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "first", {
    type: "turn.send",
    sessionId,
    text: "test",
  });
  const thread = {
    id: "child",
    parentThreadId: threadId,
    cwd: f.workspace,
    model: "same",
    source: childSpawnSource(threadId),
  };
  const child = (
    method: string,
    id: string,
    extra: Record<string, unknown> = {},
  ) =>
    f.codex.emitNotification(method, {
      threadId: thread.id,
      turnId: id,
      ...extra,
    });
  const begin = (id: string) => child("turn/started", id);
  const finish = (id: string) =>
    child("turn/completed", id, { turn: { id, status: "completed" } });
  const sample = (id: string, n: number) =>
    child("thread/tokenUsage/updated", id, { tokenUsage: usage(n, 500) });
  f.codex.emitNotification("thread/started", { thread });
  begin("first");
  sample("first", 80);
  finish("first");
  begin("first");
  sample("first", 90);
  begin("second");
  finish("first");
  sample("second", 10);
  child("thread/compacted", "second");
  sample("first", 100);
  sample("second", 10);
  sample("second", 20);
  finish("second");
  const end = waitForMessage(
    f.socket,
    (m) => (m.event as { type: string })?.type === "turn.completed",
  );
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  await end;
  await sendCommand(f, "next", { type: "turn.send", sessionId, text: "next" });
  begin("no-owner");
  f.codex.emitNotification("thread/started", { thread });
  begin("first");
  sample("first", 200);
  finish("first");
  const rows = store
    .listEvents(sessionId, 0)
    .events.filter((e) => e.type === "agent.observed");
  assert.deepEqual(
    rows.map(({ payload: p }) => [
      p.nativeTurn,
      p.status ?? (p.usage as { input?: number })?.input ?? p.kind,
    ]),
    [
      ["first", "running"],
      ["first", 80],
      ["first", "completed"],
      ["second", "running"],
      ["second", 10],
      ["second", "compacted"],
      ["second", 20],
      ["second", "completed"],
    ],
  );
  assert(
    rows.every(
      (e) => e.turnId === turnId && e.payload.nativeThread === thread.id,
    ),
  );
});

test("committed delegation binds descendants per attempt and ignores delayed or unrelated terminal events", () => {
  const make = (id: string): Session => ({
    id,
    threadId: id,
    workspace: "/fixture",
    status: "idle",
    contextSnapshot: createContextSnapshot({
      sessionId: id,
      threadId: id,
      workspace: "/fixture",
    }),
  });
  const s = make("main"),
    other = make("other");
  const seen: Observation[] = [];
  let fail = true;
  const observer = new AgentObserver(
    new Map([
      [s.id, s],
      [other.id, other],
    ]),
    (type, session, payload, ids) => {
      if (fail) throw new Error("commit failed");
      if (type !== "agent.observed") return;
      assert.equal(session.id, s.id);
      assert.equal(ids?.turnId, undefined);
      assert(isObservation(payload));
      seen.push(payload);
    },
  );
  let index = 0;
  const fact = (state: string, stepId: string, attempt: number, session = s) =>
    observer.publish("run.fact", session, {
      hash: "0".repeat(64),
      revisionId: "revision",
      runId: "run",
      index: ++index,
      stepId,
      attempt,
      state,
      model: "same",
      harness: "codex",
      ...(state === "bound"
        ? { nativeThread: stepId, nativeTurn: stepId + attempt }
        : {}),
    });
  const sample = (threadId: string, turnId: string, n = 1) =>
    observer.accept({
      method: "thread/tokenUsage/updated",
      params: { threadId, turnId, tokenUsage: usage(n, 500) },
    });
  const child = (
    id: string,
    parentThreadId: string,
    cwd = s.workspace,
    depth = 1,
  ) => {
    if (
      !observer.accept({
        method: "thread/started",
        params: {
          thread: {
            id,
            parentThreadId,
            cwd,
            model: "same",
            source: childSpawnSource(parentThreadId, depth),
          },
        },
      })
    )
      return false;
    return observer.accept({
      method: "turn/started",
      params: { threadId: id, turn: { id: id + "1" } },
    });
  };
  assert.throws(() => fact("bound", "a", 1), /commit failed/);
  fail = false;
  assert(!sample("a", "a1"));
  fact("bound", "a", 1);
  fact("bound", "b", 1);
  assert(!child("other", "a"));
  assert(!child("escape", "a", "/elsewhere"));
  assert(child("first", "a"));
  assert(child("leaf", "first", s.workspace, 2));
  assert(sample("leaf", "leaf1", 200));
  assert.deepEqual(
    seen.map((x) => x.origin),
    Array(3).fill({
      runId: "run",
      stepId: "a",
      attempt: 1,
      thread: "a",
      turn: "a1",
    }),
  );
  fact("retry", "a", 1);
  assert(!sample("leaf", "leaf1", 201));
  fact("bound", "a", 2);
  fact("failed", "a", 1);
  fact("failed", "a", 2, other);
  assert(
    observer.accept({
      method: "thread/started",
      params: {
        thread: {
          id: "retry-child",
          parentThreadId: "a",
          cwd: s.workspace,
          source: childSpawnSource("a"),
        },
      },
    }),
  );
  const retryChild = (rootTurnId: string) =>
    observer.accept({
      method: "turn/started",
      params: {
        threadId: "retry-child",
        turn: { id: "new-child", rootTurnId },
      },
    });
  const count = seen.length;
  retryChild("a1");
  retryChild("b1");
  assert.equal(seen.length, count);
  retryChild("a2");
  assert.equal(seen.length, count + 1);
  assert.deepEqual(seen.at(-1)?.origin, {
    runId: "run",
    stepId: "a",
    attempt: 2,
    thread: "a",
    turn: "a2",
  });
  assert(!sample("a", "a1"));
  assert(sample("a", "a2"));
  assert(sample("b", "b1"));
  assert.deepEqual(
    seen.slice(-2).map((x) => [x.origin?.stepId, x.origin?.attempt]),
    [
      ["a", 2],
      ["b", 1],
    ],
  );
  const base = seen.at(-1)!;
  for (const origin of [
    null,
    { ...base.origin, attempt: 0 },
    { ...base.origin, attempt: 5 },
    { ...base.origin, thread: "" },
    { ...base.origin, privateText: "bad" },
  ])
    assert(!isObservation({ ...base, origin }));
  observer.publish("session.status", s, { status: "closed" });
  assert(!sample("a", "a2", 2));
  assert(!sample("b", "b1", 2));
});

test("failed main turn releases its children even without a native completion", () => {
  const scope = { sessionId: "s", threadId: "main", workspace: "/fixture" };
  const s: Session = {
    ...scope,
    id: "s",
    status: "running",
    activeTurnId: "one",
    contextSnapshot: createContextSnapshot(scope),
  };
  const rows: string[] = [];
  const observer = new AgentObserver(
    new Map([[s.id, s]]),
    (type, _, payload, ids) => {
      if (type === "agent.observed" && ids?.turnId) rows.push(ids.turnId);
    },
  );
  const start = () =>
    observer.accept({
      method: "thread/started",
      params: {
        thread: {
          id: "child",
          parentThreadId: "main",
          cwd: s.workspace,
          source: childSpawnSource("main"),
        },
      },
    });
  assert(start());
  observer.accept({
    method: "turn/started",
    params: { threadId: "child", turnId: "initial" },
  });
  observer.publish(
    "turn.failed",
    s,
    { code: "codex_process_exited" },
    { turnId: "one" },
  );
  s.activeTurnId = "two";
  assert(
    !observer.accept({
      method: "thread/compacted",
      params: { threadId: "child", turnId: "initial" },
    }),
  );
  assert(start());
  observer.accept({
    method: "turn/started",
    params: { threadId: "child", turnId: "next" },
  });
  assert.deepEqual(rows, ["one", "two"]);
});
