import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  defaultPolicy,
  orchestrationModes,
  participationModes,
  isCoraxEvent,
  isRunFact,
  type PlanStep,
} from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  waitForMessage,
  type Fixture,
} from "./fixtures/runner-server.js";
import { delegationIntent } from "../src/orchestration/policy.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import type { CodexAppServerPort } from "../src/codex/app-server.js";
const waitFor = (f: Fixture, type: string) =>
  waitForMessage(
    f.socket,
    (m) => isCoraxEvent(m.event) && m.event.type === type,
  );
for (const mode of orchestrationModes)
  for (const participation of participationModes)
    test(`${mode}/${participation}: native round and approved workflow use distinct authorizations`, async (t) => {
      let store!: SqliteStore;
      const f = await openFixture((s) => {
        store = s;
      });
      t.after(() => f.close());
      f.codex.models = [
        { id: "mock", isDefault: true, name: "Test", efforts: [] },
      ];
      const policy = {
        ...defaultPolicy,
        mode,
        participation,
        report: "manual" as const,
      };
      assert(
        (await sendCommand(f, "settings", { type: "policy.set", policy })).ok,
      );
      const { sessionId, threadId } = await sendCommand(f, "new", {
        type: "session.create",
      });
      assert(sessionId && threadId);
      const actual: string[] = [];
      function output(agent: string) {
        actual.push(agent);
        return JSON.stringify({
          summary: "ok",
          files: [{ path: "task.txt", text: agent }],
        });
      }
      f.codex.generateCandidate = async (_p, _m, _s, bound) => {
        bound?.({ nativeThread: "worker", nativeTurn: "wt" });
        return output("worker");
      };
      const port: CodexAppServerPort = f.codex;
      port.generateInThread = async (id, _p, _m, _s, bound) => {
        assert.equal(id, threadId);
        bound?.({ nativeThread: id, nativeTurn: "mt" });
        return output("main");
      };
      async function prompt(text: string, delta: string, key: string) {
        const { turnId } = await sendCommand(f, key, {
          type: "turn.send",
          sessionId: sessionId!,
          text,
        });
        assert(turnId);
        const done = waitFor(f, "turn.completed");
        f.codex.emitNotification("item/agentMessage/delta", {
          threadId,
          turnId,
          itemId: "response",
          delta,
        });
        f.codex.emitNotification("turn/completed", {
          threadId,
          turn: { id: turnId, status: "completed" },
        });
        await done;
      }
      await prompt("hello", "hi", "ordinary");
      assert(!store.latestPlan(sessionId));
      assert.equal(f.codex.turnStarts, 1);
      const step: PlanStep = {
        stepId: "s1",
        title: "write",
        description: "create task",
        dependsOn: [],
        executorProfileId: participation === "adaptive" ? "main" : "codex",
        allowedCapabilities: ["create"],
        workspaceScope: ["task.txt"],
        acceptanceCriteria: ["check"],
        timeout: 5,
        retryPolicy: { maxRetries: 1 },
        expectedArtifacts: ["task.txt"],
      };
      await prompt(
        mode === "manual" ? "/corax orchestrate make" : "分别检查 A、B",
        JSON.stringify({ summary: "task", steps: [step], risks: [] }),
        "proposal",
      );
      const r = store.latestPlan(sessionId)!.revision;
      assert.deepEqual(r.policy, policy);
      const start = {
        type: "run.start" as const,
        sessionId,
        hash: r.hash,
        revisionId: r.revisionId,
      };
      assert(!(await sendCommand(f, "early", start)).ok);
      assert.deepEqual(actual, []);
      assert(
        (
          await sendCommand(f, "changed", {
            type: "policy.set",
            policy: { ...policy, participation: "coordinate", parallel: 1 },
          })
        ).ok,
      );
      assert(
        (
          await sendCommand(f, "approve", {
            ...start,
            type: "plan.review",
            decision: "approved",
          })
        ).ok,
      );
      const done = waitFor(f, "workflow.graph");
      assert((await sendCommand(f, "run", start)).ok);
      await done;
      const expected = participation === "coordinate" ? "worker" : "main";
      assert.deepEqual(actual, [expected]);
      assert.equal(
        readFileSync(join(f.workspace, "task.txt"), "utf8"),
        expected,
      );
      const facts = store
        .listEvents(sessionId, 0)
        .events.filter((e) => e.type === "run.fact")
        .map((e) => e.payload)
        .filter(isRunFact);
      assert.equal(
        facts.find((x) => x.state === "bound")?.nativeThread,
        expected === "main" ? threadId : "worker",
      );
      assert.equal(facts.at(-1)?.state, "completed");
    });
test("explicit restrictions win and quoted text cannot activate delegation", () => {
  for (const mode of orchestrationModes) {
    const policy = { ...defaultPolicy, mode };
    for (const text of [
      "这次自己做：并行分析 A",
      "> @codex ask",
      '"/corax delegate go"',
      "普通文本",
      "请编排版面",
    ])
      assert.equal(delegationIntent(text, policy), "native");
    assert.equal(delegationIntent("@codex check", policy), "explicit");
    assert.equal(
      delegationIntent("分别检查 A", policy),
      mode === "manual" ? "native" : mode,
    );
  }
});
test("automatic delegation is local, bounded, has a distinct actor and cannot access files", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  f.codex.models = [{ id: "mock", isDefault: true, name: "test", efforts: [] }];
  let calls = 0;
  f.codex.generateCandidate = async () => {
    calls++;
    return JSON.stringify({ summary: "review", files: [] });
  };
  await sendCommand(f, "policy", {
    type: "policy.set",
    policy: { ...defaultPolicy, mode: "auto", report: "manual" },
  });
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "request", {
    type: "turn.send",
    sessionId,
    text: "独立核验 A",
  });
  const step: PlanStep = {
    stepId: "read",
    title: "review",
    description: "review",
    dependsOn: [],
    executorProfileId: "codex",
    allowedCapabilities: ["read"],
    workspaceScope: [],
    acceptanceCriteria: ["review"],
    timeout: 5,
    retryPolicy: { maxRetries: 0 },
    expectedArtifacts: [],
  };
  const done = waitFor(f, "workflow.graph");
  f.codex.emitNotification("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "i",
    delta: JSON.stringify({ summary: "review", risks: [], steps: [step] }),
  });
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  await done;
  assert.equal(store.latestPlan(sessionId)?.review?.actor, "policy_auto");
  assert.equal(calls, 1);
});
