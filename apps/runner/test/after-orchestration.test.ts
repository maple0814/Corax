import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { defaultPolicy, isRunFact } from "@corax/protocol";
import type { CodexAppServerPort } from "../src/codex/app-server.js";
import { NativeHistory } from "../src/codex/native-history.js";
import { setup } from "./fixtures/continuity.js";
import { read } from "./fixtures/executor-choice.js";

async function scenario(t: TestContext, unknown = false) {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const { agent } = f;
  agent.models = [{ id: "mock", name: "Mock", isDefault: true, efforts: [] }];
  const port: CodexAppServerPort = agent;
  const result = JSON.stringify({ summary: "done", files: [] });
  let runs = 0;
  port.generateInThread = async (thread, _p, _m, _s, bound) => {
    runs++;
    if (unknown) throw new Error("executor_unknown");
    bound?.({ nativeThread: thread, nativeTurn: "main-task-" + runs });
    return result;
  };
  port.generateCandidate = async (_p, _m, _s, bound) => {
    bound?.({ nativeThread: "worker", nativeTurn: "only-worker" });
    return result;
  };
  assert(
    (
      await r.send({
        type: "policy.set",
        policy: {
          ...defaultPolicy,
          report: "manual",
          mode: "manual",
          parallel: 1,
        },
      })
    ).ok,
  );
  const { sessionId, threadId } = await r.send({ type: "session.create" });
  assert(sessionId && threadId);
  const { turnId } = await r.send({
    type: "turn.send",
    text: "/corax orchestrate verify",
    messageId: "plan",
    sessionId,
  });
  assert(turnId);
  const main = { ...read, executorProfileId: "main" };
  const steps = unknown
    ? [main]
    : [
        main,
        { ...main, stepId: "next", dependsOn: ["read"] },
        { ...read, stepId: "last", dependsOn: ["next"] },
      ];
  r.notify("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "answer",
    delta: JSON.stringify({ summary: "verify", risks: [], steps }),
  });
  r.finish(threadId, turnId);
  const rev = r.store.latestPlan(sessionId)?.revision;
  assert(rev);
  const scope = { sessionId, hash: rev.hash, revisionId: rev.revisionId };
  assert(
    (await r.send({ ...scope, type: "plan.review", decision: "approved" })).ok,
  );
  assert((await r.send({ ...scope, type: "run.start" })).ok);
  const events = () => r.store.listEvents(scope.sessionId, 0).events;
  const states = () =>
    events()
      .filter((e) => e.type === "run.fact")
      .map((e) => e.payload)
      .filter(isRunFact);
  for (
    let i = 0;
    i < 200 && !states().some((s) => !s.stepId && s.state !== "started");
    i++
  )
    await delay(10);
  await delay(0);
  assert.equal(states().at(-1)?.state, unknown ? "failed" : "completed");
  assert.equal(
    r.store.bindings.latest(sessionId)?.head,
    unknown ? turnId : "main-task-2",
  );
  const restart = () => {
    r.close();
    r = f.launch();
    return r;
  };
  return {
    agent,
    workspace: f.workspace,
    sessionId,
    threadId,
    turnId,
    r,
    events,
    restart,
    runs: () => runs,
  };
}
test("cold recovery checks all main task bindings but excludes the worker thread", async (t) => {
  const { agent, sessionId, threadId, turnId, workspace, restart } =
    await scenario(t);
  const turns = [turnId, "main-task-2"].map((id) => ({
    id,
    status: "completed",
    items: [],
  }));
  const calls: string[] = [];
  agent.history = new NativeHistory(workspace, async (method) => {
    calls.push(method);
    const thread = {
      id: threadId,
      cwd: workspace,
      source: "cli",
      ephemeral: false,
      status: { type: "idle" },
      turns,
      updatedAt: 1,
    };
    if (method === "thread/list")
      return { id: 1, result: { data: [thread], nextCursor: null } };
    return {
      id: 2,
      result: {
        thread,
        cwd: workspace,
        approvalPolicy: "on-request",
        sandbox: { type: "readOnly" },
      },
    };
  });
  const r = restart();
  const next = { type: "turn.send", sessionId, text: "continue" } as const;
  const before = r.store.latestSequence();
  assert.equal((await r.send(next)).error?.code, "native_diverged");
  assert.equal(r.store.latestSequence(), before);
  assert.deepEqual(calls, ["thread/list", "thread/read"]);
  turns.splice(1, 0, { id: "main-task-1", status: "completed", items: [] });
  assert.equal((await r.send(next)).turnId, "turn-2");
  assert.equal(calls.filter((method) => method === "thread/resume").length, 1);
  assert.equal(agent.turnStarts, 2);
});

for (const restart of [false, true])
  for (const source of ["notification", "reply"])
    test(
      "after main execution, a stale " +
        source +
        " cannot claim chat on " +
        (restart ? "cold resume" : "active thread"),
      async (t) => {
        const f = await scenario(t);
        const { agent, sessionId, threadId } = f;
        const r = restart ? f.restart() : f.r;
        assert.equal(
          (await r.send({ type: "session.open", sessionId })).ok,
          true,
        );
        assert.equal(agent.resumes.length, 0);
        assert.equal(agent.turnStarts, 1);
        const send = {
          type: "turn.send",
          text: "continue",
          sessionId,
          messageId: "follow",
        } as const;
        const start = agent.startTurn.bind(agent);
        agent.startTurn = async (thread, text) => {
          await start(thread, text);
          if (source === "notification") {
            r.started(thread, "main-task-1");
            r.notify("item/agentMessage/delta", {
              threadId,
              turnId: "main-task-1",
              itemId: "old",
              delta: "STALE_CANDIDATE",
            });
            r.finish(thread, "main-task-1");
            throw new Error("response_lost");
          }
          return { id: "main-task-1", raw: {} };
        };
        assert.equal((await r.send(send)).error?.code, "turn_start_uncertain");
        assert.deepEqual(
          agent.resumes,
          restart ? [[threadId, "main-task-2"]] : [],
        );
        r.started(threadId, "main-task-2");
        assert.equal((await r.send(send)).error?.code, "turn_state_unknown");
        assert.equal(r.store.bindings.latest(sessionId)?.head, "main-task-2");
        r.started(threadId, "only-worker");
        r.finish(threadId, "only-worker");
        assert.equal((await r.send(send)).turnId, "only-worker");
        assert.equal(
          f.restart().store.bindings.latest(sessionId)?.head,
          "only-worker",
        );
        assert.equal(agent.threadStarts, 1);
        assert.equal(agent.turnStarts, 2);
        assert.equal(f.runs(), 2);
        assert.deepEqual(
          f
            .events()
            .filter((e) => e.type === "turn.started")
            .map((e) => e.turnId),
          [f.turnId, "only-worker"],
        );
        assert(!JSON.stringify(f.events()).includes("STALE_CANDIDATE"));
      },
    );
test("unconfirmed main task start cannot become a new chat turn on delayed notifications", async (t) => {
  const { r, threadId, sessionId, agent, events } = await scenario(t, true);
  r.started(threadId, "unknown-task");
  r.notify("item/agentMessage/delta", {
    threadId,
    turnId: "unknown-task",
    itemId: "late",
    delta: "PRIVATE_TASK",
  });
  r.finish(threadId, "unknown-task");
  assert.equal(
    (
      await r.send({
        type: "turn.send",
        sessionId,
        text: "continue",
        messageId: "follow",
      })
    ).error?.code,
    "turn_state_unknown",
  );
  assert.equal(agent.turnStarts, 1);
  assert.equal(events().filter((e) => e.type === "turn.started").length, 1);
  assert(!JSON.stringify(events()).includes("PRIVATE_TASK"));
});
