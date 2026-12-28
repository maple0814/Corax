import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import {
  isRunFact,
  runEnded,
  type PlanStep,
  type CoraxEvent,
} from "@corax/protocol";
import { createContextSnapshot } from "../src/context/context-snapshot.js";
import { revise, reviewPlan } from "../src/domain/plan/admission.js";
import { Retryable, type Binding } from "../src/harness/worker.js";
import { Execution } from "../src/orchestration/execution.js";
import { SqliteStore } from "../src/persistence/sqlite-store.js";
import { verifyRestoredTwice } from "./fixtures/restore-copy.js";

test("32 × 8 approved steps commit once, respect dependencies and recover unchanged", (t) =>
  load(t, false));
test("32 × 8 mixed runs: failures block dependents, bounded retries, cancellation, restore and slot reuse", (t) =>
  load(t, true));

async function load(t: TestContext, mixed: boolean) {
  const workspace = realpathSync(mkdtempSync(join(tmpdir(), "corax-load-")));
  const store = new SqliteStore(join(workspace, "managed", "history.sqlite"));
  const profiles = ["limited", "regular"].map((id) => ({
    id,
    model: "same",
    harness: "codex",
    capabilities: ["read"] as const,
    concurrency: id === "limited" ? 1 : 3,
  }));
  const counters = new Map<string, number>();
  const calls = new Map<string, number>();
  let total = 0,
    limited = 0,
    peak = 0,
    maxLimited = 0,
    maxRun = 0;
  const append = (
    type: CoraxEvent["type"],
    session: { id: string; threadId: string },
    payload: CoraxEvent["payload"],
  ) => {
    const seq = store.latestSequence() + 1;
    store.appendEvent({
      version: 1,
      seq,
      eventId: `e${seq}`,
      sessionId: session.id,
      threadId: session.threadId,
      type,
      payload,
      occurredAt: new Date().toISOString(),
    });
    if (type === "run.fact" && isRunFact(payload) && runEnded(payload))
      append(
        "workflow.graph",
        session,
        store.workflow(session.id, payload.runId),
      );
  };
  const bindings = (id: string): Binding[] =>
    profiles.map((profile) => ({
      profile,
      adapter: {
        async execute({ step }, signal, bind) {
          const key = `${id}-${step.stepId}`;
          const call = (calls.get(key) ?? 0) + 1;
          calls.set(key, call);
          const n = (counters.get(id) ?? 0) + 1;
          counters.set(id, n);
          maxRun = Math.max(maxRun, n);
          peak = Math.max(peak, ++total);
          if (profile.id === "limited")
            maxLimited = Math.max(maxLimited, ++limited);
          try {
            bind?.({ nativeThread: key, nativeTurn: `t${call}` });
            await pause(2, undefined, { signal });
            if (mixed && step.stepId === "s0" && Number(id) % 4 === 1)
              throw new Error("invalid_input");
            if (
              mixed &&
              step.stepId === "s0" &&
              Number(id) % 4 === 2 &&
              call === 1
            )
              throw new Retryable();
            return { summary: "verified", files: [] };
          } finally {
            total--;
            counters.set(id, counters.get(id)! - 1);
            if (profile.id === "limited") limited--;
          }
        },
      },
    }));
  const execution = new Execution(store, append, (_target, session) =>
    bindings(session!.id),
  );
  t.after(async () => {
    await execution.stop();
    store.close();
    rmSync(workspace, { recursive: true, force: true });
  });
  const steps: PlanStep[] = Array.from({ length: 8 }, (_, n) => ({
    stepId: `s${n}`,
    title: "inspect",
    description: "check",
    executorProfileId: profiles[n % 2].id,
    dependsOn: n >= 4 ? [`s${n - 4}`] : [],
    allowedCapabilities: ["read"],
    workspaceScope: [],
    expectedArtifacts: [],
    acceptanceCriteria: ["done"],
    timeout: 15,
    retryPolicy: { maxRetries: 1 },
  }));
  function launch(i: number) {
    const id = String(i),
      threadId = "thread-" + id,
      now = new Date().toISOString();
    const session = {
      id,
      threadId,
      workspace,
      createdAt: now,
      updatedAt: now,
      status: "idle" as const,
      contextSnapshot: createContextSnapshot({
        workspace,
        sessionId: id,
        threadId,
      }),
    };
    store.saveSession(session);
    const scope = { sessionId: id, workspace, profiles };
    const revision = revise(
      { summary: "verify", risks: [], steps },
      scope,
      "planner",
    );
    const { revisionId, hash } = revision;
    const review = reviewPlan(
      { revision },
      scope,
      revisionId,
      hash,
      "approved",
    );
    append("plan.revised", session, { revision });
    append("plan.reviewed", session, { revision, review });
    const command = { sessionId: id, revisionId, hash };
    assert(execution.command(session, { type: "run.start", ...command }).ok);
    return {
      id,
      cancel: (mismatch?: "session" | "revision" | "hash") =>
        execution.command(
          mismatch === "session" ? { ...session, id: "other" } : session,
          {
            type: "run.cancel",
            ...command,
            revisionId: mismatch === "revision" ? "another" : revisionId,
            hash: mismatch === "hash" ? "0".repeat(64) : hash,
          },
        ),
    };
  }
  // Give one cancellation target active slots and leave the other seven queued.
  const order = Array.from({ length: 32 }, (_, i) => i);
  if (mixed) [order[0], order[3]] = [3, 0];
  const runs = order.map(launch);
  if (mixed) {
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(counters.get("3"), 2);
    for (const run of runs) {
      if (Number(run.id) % 4 !== 3) continue;
      assert(!run.cancel("hash").ok);
      assert(!run.cancel("revision").ok);
      assert(!run.cancel("session").ok);
      assert(run.cancel().ok);
      assert(!run.cancel().ok);
      assert(execution.busy(run.id));
      assert(
        !store
          .listEvents(run.id, 0)
          .events.some((e) => e.type === "workflow.graph"),
      );
    }
  }
  async function drain() {
    for (let i = 0; i < 2000 && runs.some((r) => execution.busy(r.id)); i++)
      await pause(5);
    assert(runs.every((r) => !execution.busy(r.id)));
    assert.deepEqual(
      [peak, maxRun, maxLimited, total, limited],
      [3, 2, 1, 0, 0],
    );
    assert([...counters.values()].every((n) => n === 0));
  }
  await drain();
  const dispatched = [...calls.values()].reduce((sum, n) => sum + n, 0);
  assert.equal(dispatched, mixed ? 8 * (8 + 7 + 9) + 2 : 256);
  runs.push(launch(32));
  await drain();
  const expected = runs.map(({ id }) => {
    const group = mixed ? Number(id) % 4 : 0;
    const { events } = store.listEvents(id, 0);
    const facts = events.map((e) => e.payload).filter(isRunFact);
    const graph = store.workflow(id, facts[0].runId);
    assert.equal(
      graph.status,
      ["completed", "failed", "completed", "cancelled"][group],
    );
    assert.deepEqual(
      events.filter((e) => e.type === "workflow.graph").map((e) => e.payload),
      [graph],
    );
    assert.equal(graph.nodes.length, steps.length);
    for (const { stepId, dependsOn } of steps) {
      const key = `${id}-${stepId}`;
      const trace = facts.filter((f) => f.stepId === stepId);
      const node = graph.nodes.find((n) => n.stepId === stepId)!;
      assert.deepEqual(node.dependsOn, dependsOn);
      const skipped =
        (group === 1 && stepId === "s4") ||
        (group === 3 && !(id === "3" && ["s0", "s1"].includes(stepId)));
      if (skipped) {
        assert.equal(node.state, "skipped");
        assert(!calls.has(key));
        assert.deepEqual(trace, []);
        continue;
      }
      const retry = group === 2 && stepId === "s0";
      const state =
        group === 3
          ? "cancelled"
          : group === 1 && stepId === "s0"
            ? "failed"
            : "succeeded";
      const attempts = retry ? 2 : 1;
      assert.equal(calls.get(key), attempts);
      assert.equal(node.state, state);
      assert.deepEqual(
        trace.map((f) => f.state),
        [
          ...(retry ? ["dispatch", "bound", "retry"] : []),
          "dispatch",
          "bound",
          state,
        ],
      );
      for (const [i, fact] of trace.entries()) {
        const attempt = Math.floor(i / 3) + 1;
        assert.equal(fact.attempt, attempt);
        if (fact.state === "bound") {
          assert.equal(fact.nativeThread, key);
          assert.equal(fact.nativeTurn, `t${attempt}`);
        }
      }
      if (state === "failed")
        assert.equal(trace.at(-1)?.detail, "invalid_input");
      for (const dep of dependsOn)
        assert(
          facts.some(
            (f) =>
              f.stepId === dep &&
              f.state === "succeeded" &&
              f.index < trace[0].index,
          ),
        );
    }
    return { id, graph, events };
  });
  verifyRestoredTwice(store, (copy) => {
    for (const { id, graph, events } of expected) {
      assert.deepEqual(copy.workflow(id, graph.runId), graph);
      assert.deepEqual(copy.listEvents(id, 0).events, events);
    }
  });
  t.diagnostic(
    `runs=32 attempts=${dispatched} peak=${peak}/${maxRun}/${maxLimited} remaining=${total} reuse=1 restoredTwice=${expected.length}`,
  );
}
