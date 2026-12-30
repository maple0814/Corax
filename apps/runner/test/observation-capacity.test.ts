import assert from "node:assert/strict";
import test from "node:test";
import { createContextSnapshot } from "../src/context/context-snapshot.js";
import { AgentObserver } from "../src/server/agent-observer.js";
import type { Session } from "../src/server/session-state.js";
import { childSpawnSource } from "./fixtures/child-spawn.js";

function pool() {
  const scope = { sessionId: "s", threadId: "main", workspace: "/fixture" };
  const session: Session = {
    ...scope,
    id: scope.sessionId,
    activeTurnId: "root",
    status: "running",
    contextSnapshot: createContextSnapshot(scope),
  };
  let reject = false;
  const rows: unknown[] = [];
  const observer = new AgentObserver(
    new Map([[session.id, session]]),
    (type, _, p) => {
      if (reject) throw Error("commit failed");
      if (type === "agent.observed")
        rows.push([p.nativeThread, p.nativeTurn, p.status ?? p.phase]);
    },
  );
  const register = (id: string) =>
    observer.accept({
      method: "thread/started",
      params: {
        thread: {
          id,
          parentThreadId: "main",
          cwd: session.workspace,
          source: childSpawnSource("main"),
        },
      },
    });
  const turn = (threadId: string, id: string, done = false) =>
    observer.accept({
      method: done ? "turn/completed" : "turn/started",
      params: {
        threadId,
        turn: {
          id,
          rootTurnId: "root",
          status: done ? "completed" : "inProgress",
        },
      },
    });
  function report(fail = false) {
    reject = fail;
    try {
      observer.publish("agent.observed", session, {
        version: 1,
        kind: "reporter",
        phase: "bound",
        nativeThread: "reporter",
        nativeTurn: "report",
        runId: "run",
        revisionId: "revision",
        hash: "0".repeat(64),
        model: "model",
      });
    } finally {
      reject = false;
    }
  }
  return { rows, register, turn, report, observer, session };
}

test("a standalone reporter only accepts samples from its own root", () => {
  const { rows, report, observer } = pool();
  report();
  for (const rootTurnId of ["root", "report"]) {
    observer.accept({
      method: "thread/tokenUsage/updated",
      params: {
        threadId: "reporter",
        turn: { id: "report", rootTurnId },
        tokenUsage: { last: { inputTokens: 10 }, total: { totalTokens: 20 } },
      },
    });
    assert.equal(rows.length, rootTurnId === "report" ? 2 : 1);
  }
  assert.deepEqual(rows.at(-1), ["reporter", "report", "usage"]);
});

test("distinct short child threads cannot starve new observations or displace active and pending children", () => {
  const { register, turn, rows } = pool();
  assert(register("pending"));
  assert(register("long"));
  turn("long", "one");
  for (let i = 0; i < 520; i++) {
    const id = `job${i}`;
    assert(register(id), id);
    turn(id, "one");
    turn(id, "one", true);
  }
  assert.equal(rows.length, 1041);
  turn("pending", "first");
  turn("long", "one", true);
  turn("job519", "next");
  assert(!turn("job0", "unbound"));
  assert(register("job0"));
  turn("job0", "one");
  turn("job0", "fresh");
  assert.deepEqual(rows.slice(1041), [
    ["pending", "first", "running"],
    ["long", "one", "completed"],
    ["job519", "next", "running"],
    ["job0", "fresh", "running"],
  ]);
});

test("reporter admission at capacity releases only a finished slot and only after commit", () => {
  const { register, turn, rows, report } = pool();
  for (let i = 0; i < 256; i++) assert(register(`job${i}`));
  assert(!register("overflow"));
  assert.throws(() => report(), /reporter_unavailable/);
  turn("job17", "one");
  turn("job17", "one", true);
  assert.throws(() => report(true), /commit failed/);
  turn("job17", "two");
  assert.throws(() => report(), /reporter_unavailable/);
  turn("job17", "two", true);
  report();
  assert(!turn("job17", "unbound"));
  assert.deepEqual(rows.slice(-3), [
    ["job17", "two", "running"],
    ["job17", "two", "completed"],
    ["reporter", "report", "bound"],
  ]);
});

test("an already running child may finish after the root, without acquiring a new child turn", () => {
  const { rows, register, turn, observer, session } = pool();
  assert(register("child"));
  assert(register("idle"));
  assert(turn("child", "job"));
  observer.publish(
    "turn.completed",
    session,
    { status: "completed" },
    { turnId: "root" },
  );
  session.activeTurnId = "next";
  turn("idle", "late");
  turn("child", "replacement");
  turn("child", "replacement", true);
  assert(turn("child", "job", true));
  turn("child", "job", true);
  assert.deepEqual(rows, [
    ["child", "job", "running"],
    ["child", "job", "completed"],
  ]);
});
