import assert from "node:assert/strict";
import test from "node:test";
import { isObservation } from "@corax/protocol";
import { setup } from "./fixtures/continuity.js";

const local = { historySource: "corax" } as const;
function children(
  r: ReturnType<ReturnType<typeof setup>["launch"]>,
  sessionId: string,
  cwd: string,
) {
  return {
    register(
      id: string,
      parentThreadId: string,
      source: unknown = {
        subAgent: {
          thread_spawn: { parent_thread_id: parentThreadId, depth: 1 },
        },
      },
    ) {
      r.notify("thread/started", {
        thread: { id, parentThreadId, cwd, source },
      });
    },
    turn(threadId: string, id: string, rootTurnId: unknown, done = false) {
      r.notify(done ? "turn/completed" : "turn/started", {
        threadId,
        turn: { id, rootTurnId, status: done ? "completed" : "inProgress" },
      });
    },
    sample(threadId: string, turnId: string) {
      r.notify("thread/tokenUsage/updated", {
        threadId,
        turnId,
        tokenUsage: { last: { inputTokens: 42 }, total: { totalTokens: 60 } },
      });
    },
    rows() {
      return r.store
        .listEvents(sessionId, 0)
        .events.filter((e) => e.type === "agent.observed")
        .map((e) => {
          const p = e.payload;
          assert(isObservation(p));
          assert(p.kind === "child" || p.kind === "usage");
          return [
            e.turnId,
            p.nativeThread,
            p.nativeTurn,
            p.kind === "child" ? p.status : p.usage.input,
          ];
        });
    },
  };
}

test("late first child start and terminal cannot cross local turns, including after cold carrier replacement", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const { sessionId } = await r.send({ type: "session.create", ...local });
  assert(sessionId);
  const send = async (text: string) => {
    const result = await r.send({
      type: "turn.send",
      ...local,
      sessionId,
      text,
      messageId: text,
    });
    assert(result.turnId);
    return result.turnId;
  };
  const first = await send("first");
  const parent = r.store.bindings.latest(sessionId)!.nativeId;
  r.finish(parent, first);
  const second = await send("second");
  assert.equal(f.agent.threadStarts, 1);
  const c = children(r, sessionId, f.workspace);
  c.register("child", parent);
  c.turn("child", "late", first);
  c.sample("child", "late");
  c.turn("child", "late", first, true);
  for (const root of ["", {}, 7, "x".repeat(129)])
    c.turn("child", "actual", root);
  assert.deepEqual(c.rows(), []);
  c.turn("child", "actual", second);
  r.notify("turn/completed", {
    threadId: "child",
    turnId: "actual",
    turn: { id: "different", rootTurnId: second, status: "completed" },
  });
  c.turn("child", "actual", first, true);
  c.sample("child", "actual");
  c.turn("child", "actual", second, true);
  const original = [
    [second, "child", "actual", "running"],
    [second, "child", "actual", 42],
    [second, "child", "actual", "completed"],
  ];
  assert.deepEqual(c.rows(), original);
  r.finish(parent, second);
  r.close();
  r = f.launch();
  assert.equal(
    (await r.send({ type: "session.open", sessionId, ...local })).continuation,
    "local",
  );
  const third = await send("third");
  const replacement = r.store.bindings.latest(sessionId)!.nativeId;
  assert.notEqual(parent, replacement);
  const next = children(r, sessionId, f.workspace);
  next.register("former", parent);
  next.turn("former", "old", second);
  next.register("new", replacement);
  next.turn("new", "unseen", second);
  next.turn("new", "valid", third);
  assert.deepEqual(next.rows(), [
    ...original,
    [third, "new", "valid", "running"],
  ]);
  assert.equal(f.agent.threadStarts, 2);
  assert.equal(f.agent.turnStarts, 3);
  assert.deepEqual(f.agent.resumes, []);
  assert.equal(r.store.listSessions(f.workspace).length, 1);
});

test("explicit non-child and contradictory spawn sources cannot claim a parent", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({ type: "session.create" });
  assert(sessionId && threadId);
  const { turnId } = await r.send({
    type: "turn.send",
    sessionId,
    text: "hello",
  });
  assert(turnId);
  const c = children(r, sessionId, f.workspace);
  for (const source of [
    "appServer",
    null,
    { subAgent: "compact" },
    { subAgent: { thread_spawn: { parent_thread_id: "other" } } },
  ]) {
    c.register("child", threadId, source);
    c.turn("child", "one", turnId);
  }
  assert.deepEqual(c.rows(), []);
  c.register("child", threadId);
  c.turn("child", "one", null);
  assert.deepEqual(c.rows(), [[turnId, "child", "one", "running"]]);
});

test("registered child may omit root on its first turn after a parent turn change, while an unknown child stays detached", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({ type: "session.create" });
  assert(sessionId && threadId);

  const first = await r.send({
    type: "turn.send",
    sessionId,
    text: "first",
  });
  assert(first.turnId);
  r.finish(threadId, first.turnId);

  const second = await r.send({
    type: "turn.send",
    sessionId,
    text: "second",
  });
  assert(second.turnId);
  const c = children(r, sessionId, f.workspace);
  c.register("known-child", threadId);
  c.turn("known-child", "second-child", undefined);
  c.sample("known-child", "second-child");
  c.turn("known-child", "second-child", undefined, true);

  // A child that has not supplied thread/started cannot be inferred from a
  // missing rootTurnId alone and must not attach to the active parent turn.
  c.turn("unknown-child", "unbound", undefined);

  assert.deepEqual(c.rows(), [
    [second.turnId, "known-child", "second-child", "running"],
    [second.turnId, "known-child", "second-child", 42],
    [second.turnId, "known-child", "second-child", "completed"],
  ]);
  r.finish(threadId, second.turnId);
});

test("a conflicting top-level and nested turn id cannot finish the active child", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({ type: "session.create" });
  assert(sessionId && threadId);
  const { turnId } = await r.send({
    type: "turn.send",
    sessionId,
    text: "hello",
  });
  assert(turnId);
  const c = children(r, sessionId, f.workspace);
  c.register("child", threadId);
  const read = async () =>
    (await r.send({ type: "session.status", sessionId })).runtime;
  assert.equal((await read())?.childAgents, 0);
  c.turn("child", "active", turnId);
  r.notify("turn/completed", {
    threadId: "child",
    turnId: "active",
    turn: { id: "stale", rootTurnId: turnId, status: "completed" },
  });
  c.sample("child", "active");
  assert.equal((await read())?.childAgents, 1);
  c.turn("child", "active", turnId, true);
  assert.equal((await read())?.childAgents, 0);
  assert.equal((await read())?.reclaim, "ready");
  assert.deepEqual(c.rows(), [
    [turnId, "child", "active", "running"],
    [turnId, "child", "active", 42],
    [turnId, "child", "active", "completed"],
  ]);
});

test("conflicting roots cannot claim a pending start, expire an approval or end the real turn", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({ type: "session.create" });
  assert(sessionId && threadId);
  let release!: () => void;
  f.agent.turnStartGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const start = f.agent.startTurn.bind(f.agent);
  const entered = new Promise<void>((resolve) => {
    f.agent.startTurn = (...args) => {
      const result = start(...args);
      resolve();
      return result;
    };
  });
  const pending = r.send({ type: "turn.send", sessionId, text: "hello" });
  await Promise.race([entered, pending]);
  assert.equal(f.agent.turnStarts, 1);
  r.notify("turn/started", {
    threadId,
    turnId: "foreign-start",
    turn: {
      id: "foreign-start",
      rootTurnId: "foreign-root",
      status: "inProgress",
    },
  });
  assert.equal(
    r.store
      .listEvents(sessionId, 0)
      .events.some(
        (event) =>
          event.type === "turn.started" && event.turnId === "foreign-start",
      ),
    false,
  );
  release();
  const { turnId } = await pending;
  assert(turnId && turnId === "turn-1");
  r.request({
    id: 43,
    method: "item/fileChange/requestApproval",
    params: {
      threadId,
      turnId,
      itemId: "pending",
      startedAtMs: Date.now(),
      grantRoot: null,
    },
  });
  const events = () => r.store.listEvents(sessionId, 0).events;
  const approvalId = events().find((e) => e.type === "approval.requested")
    ?.payload.approvalId;
  assert(typeof approvalId === "string");
  r.notify("turn/completed", {
    threadId,
    turnId,
    turn: { id: turnId, rootTurnId: "foreign-root", status: "completed" },
  });
  assert(
    !events().some(
      (e) => e.type === "turn.completed" || e.type === "approval.resolved",
    ),
  );
  assert.deepEqual(f.agent.serverResponses, []);
  const status = { type: "session.status", sessionId } as const;
  assert.equal((await r.send(status)).runtime?.approvals, 1);
  r.finish(threadId, turnId);
  assert.equal((await r.send(status)).runtime?.approvals, 0);
  assert.deepEqual(
    events()
      .filter((e) => e.type === "approval.resolved")
      .map((e) => [e.payload.approvalId, e.payload.status]),
    [[approvalId, "expired"]],
  );
  assert(
    r.store
      .listEvents(sessionId, 0)
      .events.some(
        (event) => event.type === "turn.completed" && event.turnId === turnId,
      ),
  );
});

test("a pending grandchild cannot migrate to another parent turn while a running grandchild can finish", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({ type: "session.create" });
  assert(sessionId && threadId);
  const { turnId } = await r.send({
    type: "turn.send",
    sessionId,
    text: "hello",
  });
  assert(turnId);
  const c = children(r, sessionId, f.workspace);
  c.register("child", threadId);
  c.turn("child", "a", turnId);
  c.register("pending", "child");
  c.register("active", "child");
  c.turn("active", "bg", turnId);
  c.turn("child", "a", turnId, true);
  c.turn("child", "b", turnId);
  c.turn("pending", "late", turnId);
  c.sample("active", "bg");
  c.turn("active", "bg", turnId, true);
  c.turn("active", "late", turnId);
  c.register("pending", "child");
  c.turn("pending", "current", turnId);
  assert.deepEqual(c.rows(), [
    [turnId, "child", "a", "running"],
    [turnId, "active", "bg", "running"],
    [turnId, "child", "a", "completed"],
    [turnId, "child", "b", "running"],
    [turnId, "active", "bg", 42],
    [turnId, "active", "bg", "completed"],
    [turnId, "pending", "current", "running"],
  ]);
});
