import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { isCoraxEvent, isRunFact, type PlanStep } from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { Scheduler } from "../src/orchestration/scheduler.js";
import { childSpawnSource } from "./fixtures/child-spawn.js";
const step: PlanStep = {
  stepId: "a",
  title: "check",
  description: "check",
  allowedCapabilities: ["read"],
  acceptanceCriteria: ["ok"],
  dependsOn: [],
  workspaceScope: [],
  expectedArtifacts: [],
  executorProfileId: "codex",
  timeout: 5,
  retryPolicy: { maxRetries: 1 },
};
test("same file across workflows is serialized even under case and Unicode aliases", async () => {
  const pool = new Scheduler();
  let live = 0;
  const ok = await Promise.all(
    ["café.txt", "CAFE\u0301.TXT"].map((path, i) =>
      pool.run(
        String(i),
        [{ ...step, expectedArtifacts: [path], workspaceScope: [path] }],
        [
          {
            id: "codex",
            harness: "codex",
            model: "test",
            concurrency: 2,
            capabilities: ["create"],
          },
        ],
        new AbortController(),
        async () => {
          assert.equal(++live, 1);
          await delay(15);
          live--;
        },
      ),
    ),
  );
  assert.deepEqual(ok, [true, true]);
});
for (const mode of ["stop", "retry", "unknown"])
  test(`targeted ${mode} ignores stale attempts and preserves sibling`, async (t) => {
    const retry = mode !== "stop";
    let store!: SqliteStore;
    const f = await openFixture((s) => {
      store = s;
    });
    f.codex.models = [
      { id: "mock", isDefault: true, name: "test", efforts: [] },
    ];
    let count = 0;
    const signals = new Map<string, AbortSignal>();
    const completedCandidates = new Set<string>();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    t.after(() => {
      release();
      return f.close();
    });
    f.codex.generateCandidate = async (prompt, _model, signal, bound) => {
      const a = prompt.includes('"stepId":"a"');
      const n = a ? ++count : 1;
      const key = a ? "a" + n : "b1";
      signals.set(key, signal);
      bound?.({ nativeThread: a ? key : "b", nativeTurn: "t" + n });
      if (a && n === 1)
        await delay(10000, undefined, { signal }).catch((error: unknown) => {
          if (mode === "unknown") throw new Error("executor_unknown");
          throw error;
        });
      else await gate;
      completedCandidates.add(key);
      return JSON.stringify({ summary: "ok", files: [] });
    };
    const { sessionId, threadId } = await sendCommand(f, "create", {
      type: "session.create",
    });
    assert(sessionId && threadId);
    const { turnId } = await sendCommand(f, "plan", {
      type: "turn.send",
      sessionId,
      text: "/corax parallel test",
    });
    const done = waitForMessage(
      f.socket,
      (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
    );
    f.codex.emitNotification("item/agentMessage/delta", {
      threadId,
      turnId,
      itemId: "i",
      delta: JSON.stringify({
        summary: "steps",
        risks: [],
        steps: [step, { ...step, stepId: "b" }],
      }),
    });
    f.codex.emitNotification("turn/completed", {
      threadId,
      turn: { id: turnId, status: "completed" },
    });
    await done;
    const { revisionId, hash } = store.latestPlan(sessionId)!.revision;
    const base = { sessionId, revisionId, hash };
    assert(
      (
        await sendCommand(f, "review", {
          ...base,
          type: "plan.review",
          decision: "approved",
        })
      ).ok,
    );
    const facts = () =>
      store
        .listEvents(sessionId, 0)
        .events.map((e) => e.payload)
        .filter(isRunFact);
    const both = waitForMessage(
      f.socket,
      (m) => isCoraxEvent(m.event) && m.event.payload.nativeThread === "b",
    );
    assert((await sendCommand(f, "start", { ...base, type: "run.start" })).ok);
    await both;
    const runId = facts()[0].runId;
    const observe = (id: string, parentThreadId: string, depth: number) => {
      f.codex.emitNotification("thread/started", {
        thread: {
          id,
          parentThreadId,
          cwd: f.workspace,
          model: "mock",
          source: childSpawnSource(parentThreadId, depth),
        },
      });
      f.codex.emitNotification("turn/started", {
        threadId: id,
        turn: { id: "child-turn" },
      });
      f.codex.emitNotification("thread/tokenUsage/updated", {
        threadId: id,
        turnId: "child-turn",
        tokenUsage: {
          last: { inputTokens: 40 },
          total: { totalTokens: 150 },
          modelContextWindow: 400,
        },
      });
    };
    const seen = waitForMessage(
      f.socket,
      (m) =>
        isCoraxEvent(m.event) &&
        m.event.type === "agent.observed" &&
        m.event.payload.kind === "usage" &&
        m.event.payload.nativeThread === "leaf",
    );
    observe("child", "a1", 1);
    observe("leaf", "child", 2);
    const { event } = await seen;
    assert(isCoraxEvent(event) && !event.turnId && event.threadId === threadId);
    assert.deepEqual(event.payload.origin, {
      runId,
      stepId: "a",
      attempt: 1,
      thread: "a1",
      turn: "t1",
    });
    assert(!isCoraxEvent({ ...event, turnId }));
    const action = {
      ...base,
      type: retry ? ("attempt.retry" as const) : ("attempt.stop" as const),
      runId,
      stepId: "a",
      attempt: 1,
    };
    assert(!(await sendCommand(f, "wrong", { ...action, runId: "other" })).ok);
    assert((await sendCommand(f, "correct", action)).ok);
    assert(!(await sendCommand(f, "duplicate", action)).ok);
    assert(signals.has("b1"));
    assert.equal(signals.get("b1")?.aborted, false);
    assert.equal(completedCandidates.has("b1"), false);
    const graph = waitForMessage(
      f.socket,
      (m) => isCoraxEvent(m.event) && m.event.type === "workflow.graph",
    );
    release();
    await graph;
    assert.equal(signals.get("b1")?.aborted, false);
    assert.equal(completedCandidates.has("b1"), true);
    f.codex.emitNotification("thread/compacted", {
      threadId: "leaf",
      turnId: "child-turn",
    });
    const observed = store
      .listEvents(sessionId, 0)
      .events.filter((e) => e.type === "agent.observed");
    assert.deepEqual(
      observed.map((e) => [e.payload.nativeThread, e.payload.kind]),
      [
        ["child", "child"],
        ["child", "usage"],
        ["leaf", "child"],
        ["leaf", "usage"],
      ],
    );
    assert.deepEqual(observed.at(-1)?.payload, event.payload);
    assert(observed.every((e) => isCoraxEvent(e) && !e.turnId));
    assert.equal(count, mode === "retry" ? 2 : 1);
    assert.equal(
      facts()
        .filter((x) => x.stepId === "b")
        .at(-1)?.state,
      "succeeded",
    );
    assert.equal(
      facts()
        .filter((x) => x.stepId === "a")
        .at(-1)?.state,
      mode === "unknown" ? "failed" : retry ? "succeeded" : "cancelled",
    );
    if (mode === "unknown")
      assert.equal(
        store.workflow(sessionId, runId).nodes.find((n) => n.stepId === "a")
          ?.error,
        "executor_unknown",
      );
    assert.equal(
      facts().at(-1)?.state,
      mode === "retry" ? "completed" : "failed",
    );
  });
