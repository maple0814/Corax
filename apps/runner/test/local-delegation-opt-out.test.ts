import assert from "node:assert/strict";
import test from "node:test";
import { defaultPolicy, type PlanDraft } from "@corax/protocol";
import { connect } from "../../../scripts/fixtures/delegation-runner.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { openFixture } from "./fixtures/runner-server.js";

const draft: PlanDraft = {
  summary: "review",
  risks: [],
  steps: [
    {
      stepId: "read",
      title: "review",
      description: "review",
      dependsOn: [],
      executorProfileId: "codex",
      allowedCapabilities: ["read"],
      workspaceScope: [],
      acceptanceCriteria: ["check"],
      timeout: 5,
      retryPolicy: { maxRetries: 0 },
      expectedArtifacts: [],
    },
  ],
};

test("a local turn declining delegation cannot dispatch a plan-shaped answer; the next turn still uses auto", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((db) => {
    store = db;
  });
  t.after(() => f.close());
  const probe = connect(f);
  t.after(() => probe.close());
  await probe.ready();
  const { command, events } = probe;
  Object.assign(f.codex, { providerInstanceId: "codex:test" });
  f.codex.models = ["default", "chosen"].map((id, i) => ({
    id,
    name: id,
    isDefault: i === 0,
    efforts: [],
  }));
  const starts = t.mock.method(f.codex, "startTurn");
  let candidates = 0;
  f.codex.generateCandidate = async (_text, model, _signal, bound) => {
    candidates++;
    assert.equal(model, "chosen");
    bound?.({ nativeThread: "worker", nativeTurn: "worker-turn" });
    return JSON.stringify({ summary: "review", files: [] });
  };
  const historySource = "corax" as const;
  await command({
    type: "policy.set",
    policy: { ...defaultPolicy, mode: "auto", report: "manual" },
  });
  const { sessionId } = await command({
    type: "session.create",
    historySource,
  });
  assert(sessionId);
  const request = "分别检查 A、B";
  const restricted = [
    `${request}，这次自己做，不要委派`,
    `${request}，本次自己做`,
    `${request}，本轮不委派`,
    "parallelize A and B, please don't delegate this time.",
  ];
  for (const [i, text] of [...restricted, request].entries()) {
    const { turnId } = await command({
      type: "turn.send",
      historySource,
      sessionId,
      text,
      selection: { id: "chosen" },
      messageId: `q-${i}`,
    });
    assert(turnId);
    const threadId = store.bindings.latest(sessionId)!.nativeId;
    const prompt = starts.mock.calls[i].arguments[1]!;
    assert(prompt.includes(text));
    f.codex.emitNotification("turn/started", {
      threadId,
      turn: { id: turnId },
    });
    f.codex.emitNotification("item/agentMessage/delta", {
      threadId,
      turnId,
      itemId: `answer-${i}`,
      delta: JSON.stringify(draft),
    });
    f.codex.emitNotification("turn/completed", {
      threadId,
      turn: { id: turnId, status: "completed" },
    });
    await probe.wait(
      () =>
        events.some((e) => e.type === "turn.completed" && e.turnId === turnId),
      2000,
    );
    if (i < restricted.length) {
      assert(!store.latestPlan(sessionId), text);
      assert(!events.some((e) => /^(plan|run|workflow)\./.test(e.type)));
      assert.equal(candidates, 0);
    }
  }
  await probe.wait(() => events.some((e) => e.type === "workflow.graph"), 2000);
  assert.equal(store.latestPlan(sessionId)?.review?.actor, "policy_auto");
  assert.equal(events.filter((e) => e.type === "plan.revised").length, 1);
  assert.equal(candidates, 1);
  assert.equal(f.codex.threadStarts, 1);
  assert.deepEqual(
    f.codex.selections,
    [...restricted, request].map(() => ({ id: "chosen" })),
  );
  assert.equal(store.listSessions(f.workspace).length, 1);
});
