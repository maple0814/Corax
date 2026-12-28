import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync } from "node:fs";
import {
  defaultPolicy,
  isAgentPolicy,
  isCoraxEvent,
  isPlanView,
  isWorkflowAssessment,
  type AgentPolicy,
  type PlanStep,
} from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import {
  legacyWorkspaceDatabasePath,
  providerDatabasePath,
} from "../src/persistence/session-repository.js";
import { ProviderStore } from "../src/providers/store.js";

const reporter = { instanceId: `codex:${"1".repeat(32)}`, model: "audit" };
const policy: AgentPolicy = { ...defaultPolicy, mode: "auto", reporter };
test("legacy policies remain valid and independent summaries cannot accept opaque service or tool options", () => {
  assert(isAgentPolicy(defaultPolicy));
  assert(isAgentPolicy(policy));
  for (const choice of [
    null,
    2,
    {},
    { ...reporter, tools: true },
    { ...reporter, instanceId: "codex:unknown" },
    ...[
      "",
      "api:deepseek",
      "remote:arbitrary",
      "codex:default",
      "a".repeat(129),
    ].map((model) => ({ ...reporter, model })),
  ])
    assert(!isAgentPolicy({ ...policy, reporter: choice }));
  assert(!isAgentPolicy({ ...policy, report: "manual" }));
  assert(!isAgentPolicy({ ...defaultPolicy, unexpected: true }));
});

for (const scenario of [
  "ok",
  "removed",
  "late",
  "invalid",
  "collision",
  "unbound",
] as const)
  test(
    `independent reporter: ${scenario}, reviewed receiver, minimized input and replay`,
    { skip: process.platform !== "darwin" },
    async (t) => {
      let store!: SqliteStore;
      const f = await openFixture((s) => {
        store = s;
      });
      t.after(() => f.close());
      let id = 0;
      const send = (command: Parameters<typeof sendCommand>[2]) =>
        sendCommand(f, `r${++id}`, command);
      const set = (value: AgentPolicy) =>
        send({ type: "policy.set", policy: value });
      const port = Object.assign(f.codex, {
        providerInstanceId: reporter.instanceId,
      });
      port.models = ["planner", "audit"].map((id, i) => ({
        id,
        name: id,
        isDefault: i === 0,
        efforts: [],
      }));
      assert.equal(
        (await set({ ...policy, reporter: { ...reporter, model: "absent" } }))
          .error?.code,
        "reporter_unavailable",
      );
      assert.equal(
        (
          await set({
            ...policy,
            reporter: { ...reporter, instanceId: `codex:${"2".repeat(32)}` },
          })
        ).error?.code,
        "reporter_unavailable",
      );
      assert((await set(policy)).ok);
      const reopened = new ProviderStore(
        legacyWorkspaceDatabasePath(f.projectRoot, f.workspace),
        () => {
          throw new Error("unexpected_vault");
        },
        providerDatabasePath(f.projectRoot),
      );
      try {
        assert.deepEqual(reopened.policy(), policy);
      } finally {
        reopened.close();
      }
      const { sessionId, threadId } = await send({ type: "session.create" });
      assert(sessionId && threadId);
      const events = () => store.listEvents(sessionId, 0).events;
      const wait = (type: string) =>
        waitForMessage(
          f.socket,
          (m) => isCoraxEvent(m.event) && m.event.type === type,
        );
      const { turnId } = await send({
        type: "turn.send",
        sessionId,
        text: "/corax orchestrate userPrivate",
      });
      assert(turnId);
      const step: PlanStep = {
        stepId: "privateName",
        title: "privateTitle",
        description: "privateDetail",
        acceptanceCriteria: ["privateCriteria"],
        allowedCapabilities: ["read"],
        dependsOn: [],
        workspaceScope: [],
        expectedArtifacts: [],
        executorProfileId: "codex",
        timeout: 5,
        retryPolicy: { maxRetries: 0 },
      };
      const calls: string[] = [];
      let received = "";
      port.generateCandidate = async (prompt, model, _signal, bound) => {
        calls.push(model);
        if (model === "planner") {
          bound?.({ nativeThread: "worker", nativeTurn: "work" });
          return JSON.stringify({ summary: "privateOutput", files: [] });
        }
        received = prompt;
        if (scenario !== "unbound")
          bound?.({
            nativeThread: scenario === "collision" ? threadId : "report",
            nativeTurn: "review",
          });
        const sample = (total: number, id = "review", thread = "report") =>
          port.emitNotification("thread/tokenUsage/updated", {
            threadId: thread,
            turnId: id,
            tokenUsage: {
              last: { inputTokens: 10 },
              total: { totalTokens: total },
              modelContextWindow: 200,
            },
          });
        sample(45, "unrelated");
        sample(20);
        sample(20);
        port.emitNotification("thread/compacted", {
          threadId: "report",
          turnId: "review",
        });
        sample(19);
        sample(30);
        port.emitNotification("thread/started", {
          thread: { id: "phantom", cwd: f.workspace, parentThreadId: "report" },
        });
        port.emitNotification("turn/started", {
          threadId: "phantom",
          turn: { id: "child" },
        });
        sample(80, "child", "phantom");
        if (scenario === "late")
          port.providerInstanceId = `codex:${"f".repeat(32)}`;
        return JSON.stringify({
          result: "evidence_only",
          summary: "observed",
          ...(scenario === "invalid" ? { tool: "send" } : {}),
        });
      };
      const done = wait("turn.completed");
      port.emitNotification("item/agentMessage/delta", {
        threadId,
        turnId,
        itemId: "response",
        delta: JSON.stringify({
          summary: "privateGoal",
          steps: [step],
          risks: [],
        }),
      });
      port.emitNotification("turn/completed", {
        threadId,
        turn: { id: turnId, status: "completed" },
      });
      await done;
      const view = store.latestPlan(sessionId)!;
      assert(isPlanView(view) && !view.review);
      assert.deepEqual(view.revision.policy, policy);
      assert(
        !isPlanView({
          revision: { ...view.revision, mainInstance: "codex:unknown:other" },
        }),
      );
      assert.deepEqual(calls, []);
      const { revisionId, hash } = view.revision;
      const scope = { sessionId, revisionId, hash };
      assert(
        (await send({ ...scope, type: "plan.review", decision: "approved" }))
          .ok,
      );
      assert((await set(defaultPolicy)).ok);
      if (scenario === "removed") port.models = port.models.slice(0, 1);
      const assessed = wait("workflow.assessed");
      assert((await send({ ...scope, type: "run.start" })).ok);
      await assessed;
      port.emitNotification("thread/compacted", {
        threadId: "report",
        turnId: "review",
      });
      const rows = events();
      const observations = rows.filter((e) => e.type === "agent.observed");
      assert.deepEqual(
        observations.map((e) => e.payload.phase),
        ["removed", "collision", "unbound"].includes(scenario)
          ? []
          : ["bound", "usage", "compacted", "usage"],
      );
      for (const e of observations) {
        assert(
          isCoraxEvent(e) &&
            e.threadId === threadId &&
            !e.turnId &&
            !e.itemId &&
            e.payload.kind === "reporter" &&
            e.payload.hash === hash &&
            e.payload.nativeThread === "report" &&
            e.payload.nativeTurn === "review",
        );
        assert(!isCoraxEvent({ ...e, turnId }));
        assert(
          !isCoraxEvent({
            ...e,
            payload: {
              ...e.payload,
              origin: {
                thread: "report",
                turn: "review",
                runId: "run",
                stepId: "s",
                attempt: 1,
              },
            },
          }),
        );
      }
      assert.equal(
        rows.find((e) => e.type === "workflow.graph")?.payload.status,
        "completed",
      );
      const opinions = rows.map((e) => e.payload).filter(isWorkflowAssessment);
      assert.equal(opinions.length, 1);
      assert.equal(opinions[0].model, "audit");
      assert.equal(opinions[0].hash, hash);
      assert.equal(
        opinions[0].result,
        scenario === "ok" ? "evidence_only" : "unavailable",
      );
      assert.equal(opinions[0].summary, scenario === "ok" ? "observed" : null);
      if (scenario !== "removed") {
        assert.doesNotMatch(received, /private|planner|userPrivate|worker/i);
        assert.match(received, /"status":"succeeded"/);
      }
      assert(
        (await send({ type: "session.replay", sessionId, lastSeq: 0 })).ok,
      );
      assert(
        (
          await send({
            type: "diagram.generate",
            sessionId,
            basis: "latest",
            files: [],
          })
        ).ok,
      );
      assert.deepEqual(
        calls,
        scenario === "removed" ? ["planner"] : ["planner", "audit"],
      );
      assert.deepEqual(events(), rows);
      assert.deepEqual(readdirSync(f.workspace), [".corax"]);
    },
  );
