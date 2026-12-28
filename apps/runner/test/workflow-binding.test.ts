import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import type { CoraxEvent, RunFact } from "@corax/protocol";
import { revise, reviewPlan } from "../src/domain/plan/admission.js";
import { SqliteStore } from "../src/persistence/sqlite-store.js";

for (const [harness, second, valid] of [
  ["api", { callId: "first" }, false],
  ["api", { callId: "second" }, true],
  ["codex", { nativeThread: "main", nativeTurn: "first" }, false],
  ["codex", { nativeThread: "main", nativeTurn: "second" }, true],
  ["codex", { nativeThread: "other", nativeTurn: "first" }, true],
] as const) {
  test(`cold workflow recovery: ${harness} retry ${JSON.stringify(second)}`, (t) => {
    const workspace = realpathSync(
      mkdtempSync(join(tmpdir(), "corax-binding-")),
    );
    const path = join(workspace, "data", "history.sqlite");
    let store = new SqliteStore(path);
    t.after(() => {
      store.close();
      rmSync(workspace, { recursive: true, force: true });
    });
    const now = new Date().toISOString();
    const sessionId = "session",
      threadId = "thread";
    store.saveSession({
      id: sessionId,
      threadId,
      workspace,
      status: "idle",
      createdAt: now,
      updatedAt: now,
      contextSnapshot: { workspace },
    });
    const append = (
      type: CoraxEvent["type"],
      payload: CoraxEvent["payload"],
    ) => {
      const seq = store.latestSequence() + 1;
      store.appendEvent({
        version: 1,
        seq,
        eventId: `e${seq}`,
        sessionId,
        threadId,
        occurredAt: now,
        type,
        payload,
      });
    };
    const scope = {
      sessionId,
      workspace,
      profiles: [
        {
          id: "worker",
          harness,
          model: "model",
          capabilities: ["read"] as const,
          concurrency: 1,
        },
      ],
    };
    const revision = revise(
      {
        summary: "read",
        risks: [],
        steps: [
          {
            stepId: "check",
            title: "check",
            description: "check",
            dependsOn: [],
            executorProfileId: "worker",
            allowedCapabilities: ["read"],
            workspaceScope: [],
            expectedArtifacts: [],
            acceptanceCriteria: ["checked"],
            timeout: 5,
            retryPolicy: { maxRetries: 1 },
          },
        ],
      },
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
    append("plan.revised", { revision });
    append("plan.reviewed", { revision, review });
    const run = { runId: "run", revisionId, hash };
    const step = {
      ...run,
      stepId: "check",
      model: "model",
      harness,
      attempt: 1,
    };
    const first =
      harness === "api"
        ? { callId: "first" }
        : { nativeThread: "main", nativeTurn: "first" };
    const facts: RunFact[] = [
      { ...run, index: 1, state: "started" },
      { ...step, index: 2, state: "dispatch", inputs: [] },
      { ...step, index: 3, state: "bound", ...first },
      { ...step, index: 4, state: "retry" },
      { ...step, index: 5, attempt: 2, state: "dispatch", inputs: [] },
      { ...step, index: 6, attempt: 2, state: "bound", ...second },
      { ...step, index: 7, attempt: 2, state: "succeeded" },
      { ...run, index: 8, state: "completed" },
    ];
    for (const fact of facts) append("run.fact", fact);
    for (let i = 0; i < 2; i++) {
      store.close();
      store = new SqliteStore(path);
      store.recoverInterrupted();
      const events = store.listEvents(sessionId, 0).events;
      assert.deepEqual(
        events.filter((e) => e.type === "run.fact").map((e) => e.payload),
        facts,
      );
      const graphs = events.filter((e) => e.type.startsWith("workflow."));
      assert.equal(graphs.length, 1);
      if (valid) {
        assert.equal(graphs[0].type, "workflow.graph");
        assert.deepEqual(
          store.workflow(sessionId, "run").nodes[0].retries,
          [4],
        );
      } else {
        assert.equal(graphs[0].type, "workflow.unavailable");
        assert.equal(graphs[0].payload.code, "graph_inconsistent");
        assert.throws(() => store.workflow(sessionId, "run"), /graph_receipt/);
        assert.throws(
          () => store.exportReport(sessionId, "run"),
          /invalid_report/,
        );
      }
    }
  });
}
