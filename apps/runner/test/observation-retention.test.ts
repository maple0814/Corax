import assert from "node:assert/strict";
import test from "node:test";
import { type CoraxEvent, isCoraxEvent } from "@corax/protocol";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import {
  openFixture,
  sendCommand,
  startFixture,
  waitForMessage,
} from "./fixtures/runner-server.js";
import { childSpawnSource } from "./fixtures/child-spawn.js";

test("reopening an interrupted parent and child twice preserves observations without reviving either turn", async (t) => {
  let store!: SqliteStore;
  const capture = (s: SqliteStore) => {
    store = s;
  };
  const f = await openFixture(capture);
  t.after(f.close);
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "run", {
    type: "turn.send",
    sessionId,
    text: "observe",
  });
  assert(turnId);
  const child = { threadId: "child", turnId: "one" };
  const observed = waitForMessage(
    f.socket,
    (m) =>
      isCoraxEvent(m.event) &&
      m.event.type === "agent.observed" &&
      m.event.payload.kind === "usage",
  );
  f.codex.emitNotification("thread/started", {
    thread: {
      id: child.threadId,
      parentThreadId: threadId,
      cwd: f.workspace,
      model: "same",
      source: childSpawnSource(threadId),
    },
  });
  f.codex.emitNotification("turn/started", child);
  const sample = {
    ...child,
    tokenUsage: {
      last: { inputTokens: 10 },
      total: { totalTokens: 20 },
      modelContextWindow: 100,
    },
  };
  f.codex.emitNotification("thread/tokenUsage/updated", sample);
  await observed;
  const events = () => store.listEvents(sessionId, 0).events;
  const before = events();
  const records = before.filter((e) => e.type === "agent.observed");
  assert.deepEqual(
    records.map((e) => e.payload.kind),
    ["child", "usage"],
  );
  assert(
    records.every(
      (e) =>
        e.turnId === turnId &&
        e.payload.nativeThread === child.threadId &&
        e.payload.nativeTurn === child.turnId,
    ),
  );
  // The fake server never acknowledges interruption. Only a restart can settle it.
  await f.stopRunner();
  let recovered: CoraxEvent[] | undefined;
  for (const i of [1, 2]) {
    const next = await startFixture(
      f.projectRoot,
      f.workspace,
      `dev-child-reopen-${i}`,
      capture,
    );
    try {
      const log = events();
      assert.deepEqual(log.slice(0, before.length), before);
      assert.deepEqual(
        log.filter((e) => e.type === "agent.observed"),
        records,
      );
      assert.deepEqual(
        log
          .filter((e) => e.payload.reason === "runner_restart")
          .map((e) => [e.type, e.payload.status]),
        [["session.status", "interrupted"]],
      );
      assert.equal(log.at(-1)?.payload.reason, "runner_restart");
      if (recovered) assert.deepEqual(log, recovered);
      recovered = log;
      next.codex.emitNotification("turn/started", child);
      next.codex.emitNotification("thread/tokenUsage/updated", sample);
      next.codex.emitNotification("turn/completed", {
        ...child,
        turn: { id: child.turnId, status: "completed" },
      });
      const replay = await sendCommand(next, "replay", {
        type: "session.replay",
        sessionId,
        lastSeq: 0,
      });
      assert(replay.ok && replay.replayComplete);
      assert.deepEqual(events(), log);
      assert.equal(next.codex.threadStarts, 0);
      assert.equal(next.codex.turnStarts, 0);
    } finally {
      await next.stopRunner();
    }
  }
});

test("a long native turn keeps its usage watermark and compaction IDs across 513 completed child turns", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(f.close);
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "send", {
    type: "turn.send",
    text: "long",
    sessionId,
  });
  assert(turnId);
  const emit = f.codex.emitNotification.bind(f.codex);
  const main = { threadId, turnId };
  const sample = (scope: typeof main, input: number) =>
    emit("thread/tokenUsage/updated", {
      ...scope,
      tokenUsage: {
        last: { inputTokens: input },
        total: { totalTokens: input + 100 },
        modelContextWindow: 400,
      },
    });
  const compact = (scope: typeof main, id: string) =>
    emit("item/completed", {
      ...scope,
      item: { type: "contextCompaction", id },
    });
  sample(main, 20);
  compact(main, "first-boundary");
  sample(main, 200);
  emit("thread/started", {
    thread: {
      id: "worker",
      parentThreadId: threadId,
      cwd: f.workspace,
      source: childSpawnSource(threadId),
    },
  });
  for (let i = 1; i <= 513; i++) {
    const scope = { threadId: "worker", turnId: `turn-${i}` };
    emit("turn/started", scope);
    if (i === 513) compact(scope, "first-boundary");
    sample(scope, 10);
    emit("turn/completed", {
      ...scope,
      turn: { id: scope.turnId, status: "completed" },
    });
    if (i % 64 === 0)
      await new Promise<void>((resolve) => setImmediate(resolve));
  }
  sample(main, 20);
  compact(main, "first-boundary");
  sample(main, 201);
  compact(main, "next-boundary");
  sample(main, 210);
  const done = waitForMessage(
    f.socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
  );
  emit("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  await done;
  const events: CoraxEvent[] = [];
  for (;;) {
    const page = store.listEvents(sessionId, events.at(-1)?.seq ?? 0);
    events.push(...page.events);
    if (!page.hasMore) break;
    assert(page.events.length);
  }
  const rows = events
    .filter((e) => e.type === "agent.observed")
    .map((e) => e.payload);
  const inputs = (id: string) =>
    rows
      .filter((p) => p.nativeThread === id && p.kind !== "child")
      .map((p) => (p.usage as { input: number } | undefined)?.input ?? p.kind);
  assert.deepEqual(inputs(threadId), [
    20,
    "compacted",
    200,
    201,
    "compacted",
    210,
  ]);
  assert.deepEqual(inputs("worker"), [...Array(512).fill(10), "compacted", 10]);
  assert.equal(rows.filter((p) => p.kind === "child").length, 1026);
  assert.doesNotMatch(JSON.stringify(rows), /first-boundary|next-boundary/);
});

test("same-total enrichment adds only compatible fields and cannot resurrect compacted context", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(f.close);
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "run", {
    type: "turn.send",
    sessionId,
    text: "observe",
  });
  assert(turnId);
  const sample = (
    inputTokens: number,
    modelContextWindow?: number,
    outputTokens?: number,
  ) =>
    f.codex.emitNotification("thread/tokenUsage/updated", {
      threadId,
      turnId,
      tokenUsage: {
        last: { inputTokens, outputTokens },
        total: { totalTokens: 100 },
        modelContextWindow,
      },
    });
  sample(70);
  sample(70, 200);
  sample(70, 200);
  sample(80, 200, 20);
  f.codex.emitNotification("thread/compacted", { threadId, turnId });
  sample(70, 200, 30);
  await new Promise((resolve) => setImmediate(resolve));
  const observations = store
    .listEvents(sessionId, 0)
    .events.filter((e) => e.type === "agent.observed");
  assert.deepEqual(
    observations.map((o) => o.payload.kind),
    ["usage", "usage", "compacted"],
  );
  assert.deepEqual(observations[1].payload.usage, {
    input: 70,
    total: 100,
    window: 200,
  });
});
