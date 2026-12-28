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
  isWorkflowGraph,
  matchesComparison,
} from "@corax/protocol";
import { revise, reviewPlan } from "../src/domain/plan/admission.js";
import { SqliteStore } from "../src/persistence/sqlite-store.js";
import { openFixture, sendCommand } from "./fixtures/runner-server.js";

test("three saved runs keep their own preceding comparison after recovery and two cold opens", (t) => {
  const workspace = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-comparison-")),
  );
  const path = join(workspace, "data", "history.sqlite");
  let store = new SqliteStore(path);
  t.after(() => {
    store.close();
    rmSync(workspace, { recursive: true, force: true });
  });
  const now = new Date().toISOString();
  const sessionId = "callback",
    threadId = "root";
  store.saveSession({
    id: sessionId,
    threadId,
    workspace,
    status: "idle",
    createdAt: now,
    updatedAt: now,
    contextSnapshot: { workspace },
  });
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
  for (const runId of ["first", "second", "third"]) {
    const revision = revise(
      {
        summary: "callback",
        risks: [],
        steps: [
          {
            stepId: "verify",
            title: "verify",
            description: runId === "first" ? "initial check" : "revised check",
            dependsOn: [],
            executorProfileId: "checksum",
            allowedCapabilities: ["read"],
            workspaceScope: ["approved.txt"],
            expectedArtifacts: [],
            acceptanceCriteria: ["digest"],
            timeout: 5,
            retryPolicy: { maxRetries: 0 },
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
    const fact = { revisionId, hash, runId };
    const check = {
      ...fact,
      stepId: "verify",
      attempt: 1,
      harness: "checksum",
      model: "sha256",
    };
    const file = {
      file: "approved.txt",
      sha256: (runId === "first" ? "a" : "b").repeat(64),
    };
    append("run.fact", { ...fact, index: 1, state: "started" });
    append("run.fact", {
      ...check,
      index: 2,
      state: "dispatch",
      inputs: [{ ...file, bytes: 1 }],
    });
    append("run.fact", { ...check, index: 3, state: "verified", ...file });
    append("run.fact", { ...check, index: 4, state: "succeeded" });
    append("run.fact", { ...fact, index: 5, state: "completed" });
    store.recoverInterrupted();
  }
  const saved = store.listEvents(sessionId, 0).events;
  const graphs = saved
    .filter((e) => e.type === "workflow.graph")
    .map((e) => e.payload)
    .filter(isWorkflowGraph);
  assert.equal(graphs.length, 3);
  const [first, second, third] = graphs;
  assert(!first.comparison);
  assert.deepEqual(second.comparison, {
    previousRunId: "first",
    steps: [{ stepId: "verify", fields: ["description", "artifacts"] }],
  });
  assert.deepEqual(third.comparison, { previousRunId: "second", steps: [] });
  assert(matchesComparison(first, second) && matchesComparison(second, third));
  assert(!matchesComparison(first, third));
  for (let i = 0; i < 2; i++) {
    store.close();
    store = new SqliteStore(path);
    store.recoverInterrupted();
    assert.deepEqual(store.listEvents(sessionId, 0).events, saved);
    for (const graph of graphs)
      assert.deepEqual(store.workflow(sessionId, graph.runId), graph);
  }
});

for (const mode of [
  "legacy",
  "after-start",
  "no-original",
  "altered",
  "file-scope",
  "newer-plan",
  "wrong-attempt",
  "late-receipt",
  "duplicate-receipt",
  "intent-retry",
  "dependency",
  "unconfirmed",
  "wrong-digest",
  "input-match",
  "input-mismatch",
  "early-success",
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
          id: "codex",
          model: "work",
          harness: "codex",
          capabilities: ["create"] as const,
          concurrency: 1,
        },
        {
          id: "checksum",
          model: "sha256",
          harness: "checksum",
          capabilities: ["read"] as const,
          concurrency: 1,
        },
      ],
    };
    const writer: PlanStep = {
      ...step,
      stepId: "write",
      executorProfileId: "codex",
      allowedCapabilities: ["create"],
      expectedArtifacts: ["approved.txt"],
      retryPolicy: { maxRetries: 1 },
    };
    const revision = revise(
      {
        summary: "audit",
        risks: [],
        steps: [writer, { ...step, dependsOn: ["write"] }],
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
    if (mode === "newer-plan") append("plan.invalid", { code: "invalid_plan" });
    if (mode === "dependency")
      append("run.fact", {
        ...fact,
        index: 2,
        state: "dispatch",
        stepId: "verify",
        attempt: 1,
        harness: "checksum",
        model: "sha256",
      });
    if (
      [
        "wrong-attempt",
        "late-receipt",
        "duplicate-receipt",
        "intent-retry",
        "unconfirmed",
        "wrong-digest",
        "input-match",
        "input-mismatch",
        "early-success",
        "file-scope",
      ].includes(mode)
    ) {
      const tag = {
        ...fact,
        stepId: "write",
        attempt: 1,
        harness: "codex",
        model: "work",
      };
      const file = {
        file: mode === "file-scope" ? "another.txt" : "approved.txt",
        sha256: "b".repeat(64),
      };
      append("run.fact", { ...tag, index: 2, state: "dispatch" });
      append("run.fact", { ...tag, ...file, index: 3, state: "intent" });
      if (mode === "intent-retry")
        append("run.fact", { ...tag, index: 4, state: "retry" });
      else if (mode === "early-success")
        append("run.fact", { ...tag, index: 4, state: "succeeded" });
      else if (mode === "late-receipt") {
        append("run.fact", { ...tag, index: 4, state: "failed" });
        append("run.fact", { ...tag, ...file, index: 5, state: "created" });
      } else if (mode !== "unconfirmed") {
        append("run.fact", {
          ...tag,
          ...file,
          index: 4,
          state: "created",
          attempt: mode === "wrong-attempt" ? 2 : 1,
          sha256: mode === "wrong-digest" ? "c".repeat(64) : file.sha256,
        });
        if (mode === "duplicate-receipt")
          append("run.fact", { ...tag, ...file, index: 5, state: "created" });
        if (mode === "input-match" || mode === "input-mismatch") {
          const verifier = {
            ...tag,
            stepId: "verify",
            harness: "checksum",
            model: "sha256",
          };
          append("run.fact", { ...tag, index: 5, state: "succeeded" });
          append("run.fact", {
            ...verifier,
            index: 6,
            state: "dispatch",
            inputs: [{ ...file, bytes: 1 }],
          });
          append("run.fact", {
            ...verifier,
            index: 7,
            state: "verified",
            file: file.file,
            sha256: mode === "input-match" ? file.sha256 : "c".repeat(64),
          });
          append("run.fact", { ...verifier, index: 8, state: "succeeded" });
          append("run.fact", { ...fact, index: 9, state: "completed" });
        }
      }
    }
    store.recoverInterrupted();
    store.recoverInterrupted();
    const events = store.listEvents(sessionId, 0).events;
    const result = events.filter((e) => e.type.startsWith("workflow."));
    assert.equal(result.length, 1);
    assert.equal(
      events.filter(
        (e) => e.type === "run.fact" && e.payload.state === "interrupted",
      ).length,
      mode === "input-match" || mode === "input-mismatch" ? 0 : 1,
    );
    if (mode === "input-match") {
      assert.equal(result[0].type, "workflow.graph");
      const graph = store.workflow(sessionId, "run");
      assert.equal(graph.status, "completed");
      assert.deepEqual(
        graph.artifacts.map((a) => a.action),
        ["created", "verified"],
      );
    } else if (mode === "unconfirmed") {
      assert.equal(result[0].type, "workflow.graph");
      const graph = store.workflow(sessionId, "run");
      assert.deepEqual(
        graph.artifacts.map((a) => a.action),
        ["unconfirmed"],
      );
      assert.deepEqual(
        graph.nodes.map((n) => n.state),
        ["interrupted", "skipped"],
      );
    } else if (mode === "newer-plan")
      assert.equal(result[0].type, "workflow.graph");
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
