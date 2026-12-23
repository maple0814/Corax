import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  type CoraxEvent,
  type PlanStep,
  isPlanView,
  isMemoryRecord,
} from "@corax/protocol";
import { revise, reviewPlan } from "../src/domain/plan/admission.js";
import { SqliteStore } from "../src/persistence/sqlite-store.js";
import { openFixture, sendCommand } from "./fixtures/runner-server.js";

for (const mode of [
  "legacy",
  "after-start",
  "no-original",
  "altered",
  "file-scope",
  "newer-plan",
] as const) {
  test(`workflow recovery: ${mode}`, (t) => {
    const workspace = realpathSync(mkdtempSync(join(tmpdir(), "corax-graph-")));
    const store = new SqliteStore(join(workspace, "data", "history.sqlite"));
    t.after(() => {
      store.close();
      rmSync(workspace, { recursive: true, force: true });
    });
    const sessionId = "session",
      threadId = "thread",
      now = new Date().toISOString();
    store.saveSession({
      id: sessionId,
      threadId,
      workspace,
      status: "idle",
      createdAt: now,
      updatedAt: now,
      contextSnapshot: { workspace },
    });
    function append(type: CoraxEvent["type"], payload: CoraxEvent["payload"]) {
      const seq = store.latestSequence() + 1;
      store.appendEvent({
        type,
        seq,
        sessionId,
        threadId,
        eventId: `event-${seq}`,
        payload,
        version: 1,
        occurredAt: now,
      });
    }
    const step: PlanStep = {
      stepId: "verify",
      title: "verify",
      description: "check file",
      dependsOn: [],
      executorProfileId: "checksum",
      allowedCapabilities: ["read"],
      workspaceScope: ["approved.txt"],
      expectedArtifacts: [],
      acceptanceCriteria: ["digest"],
      timeout: 5,
      retryPolicy: { maxRetries: 0 },
    };
    const scope = {
      workspace,
      sessionId,
      profiles: [
        {
          id: "checksum",
          model: "sha256",
          harness: "checksum",
          capabilities: ["read"] as const,
          concurrency: 1,
        },
      ],
    };
    const revision = revise(
      { summary: "audit", risks: [], steps: [step] },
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
    const fact = { revisionId, hash, runId: "run" };
    if (mode === "legacy") {
      delete revision.executors;
      revision.draft.steps = Array.from({ length: 5 }, (_, i) => ({
        ...step,
        stepId: `v${i}`,
        workspaceScope: Array.from({ length: 26 }, (_, k) => `file${k}.txt`),
      }));
    } else assert(!isPlanView({ revision: { ...revision, executors: [] } }));
    if (mode !== "no-original") append("plan.revised", { revision });
    if (mode === "altered") revision.draft.summary = "other";
    if (mode !== "after-start") append("plan.reviewed", { revision, review });
    append("run.fact", { ...fact, state: "started", index: 1 });
    if (mode === "after-start") append("plan.reviewed", { revision, review });
    if (mode === "file-scope")
      append("run.fact", {
        ...fact,
        state: "verified",
        stepId: "verify",
        index: 2,
        harness: "checksum",
        model: "sha256",
        attempt: 1,
        file: "another.txt",
        sha256: "a".repeat(64),
      });
    if (mode === "newer-plan") append("plan.invalid", { code: "invalid_plan" });
    store.recoverInterrupted();
    store.recoverInterrupted();
    const events = store.listEvents(sessionId, 0).events;
    const result = events.filter((e) => e.type.startsWith("workflow."));
    assert.equal(result.length, 1);
    assert.equal(
      events.filter(
        (e) => e.type === "run.fact" && e.payload.state === "interrupted",
      ).length,
      1,
    );
    if (mode === "newer-plan") assert.equal(result[0].type, "workflow.graph");
    else {
      assert.equal(result[0].type, "workflow.unavailable");
      assert.equal(
        result[0].payload.code,
        mode === "legacy" ? "legacy_plan" : "graph_inconsistent",
      );
      assert.throws(() => store.exportReport(sessionId, "run"));
    }
  });
}

test("execution memories are isolated by selected executor on the Runner bridge", async (t) => {
  const f = await openFixture();
  t.after(() => f.close());
  f.codex.models = ["a", "b"].map((id) => ({
    id,
    name: id,
    efforts: [],
    isDefault: id === "a",
  }));
  assert((await sendCommand(f, "catalog", { type: "models.list" })).ok);
  const proposed = await sendCommand(f, "proposal", {
    type: "memory.propose",
    executor: "b",
    scope: "execution",
    days: 1,
    key: "style",
    value: "brief",
  });
  assert(
    "memories" in proposed &&
      Array.isArray(proposed.memories) &&
      isMemoryRecord(proposed.memories[0]),
  );
  const { id } = proposed.memories[0];
  assert(
    !(
      await sendCommand(f, "other", {
        type: "memory.confirm",
        executor: "a",
        id,
      })
    ).ok,
  );
  assert(
    (await sendCommand(f, "own", { type: "memory.confirm", executor: "b", id }))
      .ok,
  );
  const list = await sendCommand(f, "list", {
    type: "memory.list",
    executor: "a",
  });
  assert("memories" in list);
  assert.deepEqual(list.memories, []);
});
