import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPolicy,
  isWorkflowGraph,
  reportModes,
  type WorkflowGraph,
} from "@corax/protocol";
import { FakeCodex } from "./fixtures/runner-server.js";
import { revise } from "../src/domain/plan/admission.js";
import {
  Assessments,
  decodeAssessment,
} from "../src/orchestration/assessment.js";
import { compareRuns } from "../src/persistence/workflow-diff.js";
const plan = revise(
  {
    summary: "Inspect digest",
    risks: [],
    steps: [
      {
        stepId: "verify",
        title: "verify",
        description: "check file",
        dependsOn: [],
        executorProfileId: "checksum",
        allowedCapabilities: ["read"],
        workspaceScope: ["internal.txt"],
        expectedArtifacts: [],
        acceptanceCriteria: ["digest"],
        timeout: 5,
        retryPolicy: { maxRetries: 0 },
      },
    ],
  },
  {
    workspace: "/private/project",
    sessionId: "session",
    profiles: [
      {
        id: "checksum",
        harness: "checksum",
        model: "sha256",
        concurrency: 1,
        capabilities: ["read"],
      },
    ],
  },
  "planner",
);
const graph: WorkflowGraph = {
  runId: "run",
  revisionId: plan.revisionId,
  hash: plan.hash,
  status: "completed",
  generatedAt: plan.createdAt,
  changes: [],
  commands: [],
  tests: [],
  nodes: [
    {
      stepId: "verify",
      title: "verify",
      description: "check file",
      dependsOn: [],
      harness: "checksum",
      model: "sha256",
      state: "succeeded",
      ms: 5,
      retries: [],
      evidence: 4,
      error: null,
    },
  ],
  artifacts: [
    {
      file: "internal.txt",
      stepId: "verify",
      action: "verified",
      index: 3,
      sha256: "a".repeat(64),
    },
  ],
};
test("workflow diff ignores timing and sequence noise but records changed outputs and retries", () => {
  const next = structuredClone(graph);
  next.runId = "next";
  next.nodes[0].ms++;
  next.nodes[0].evidence++;
  next.artifacts[0].index++;
  assert.deepEqual(compareRuns(graph, next).steps, []);
  next.artifacts[0].sha256 = "b".repeat(64);
  next.nodes[0].retries.push(2);
  next.comparison = compareRuns(graph, next);
  assert.deepEqual(next.comparison, {
    previousRunId: "run",
    steps: [{ stepId: "verify", fields: ["retries", "artifacts"] }],
  });
  assert(isWorkflowGraph(next));
  assert(
    !isWorkflowGraph({
      ...next,
      comparison: {
        ...next.comparison,
        steps: [{ stepId: "verify", fields: ["other"] }],
      },
    }),
  );
});
test("invalid planner assessment does not change the workflow or disclose the workspace", async () => {
  const codex = new FakeCodex();
  let input = "",
    author = "";
  codex.generateCandidate = async (prompt, model) => {
    input = prompt;
    author = model;
    return JSON.stringify({
      result: "needs_review",
      summary: "token: example",
    });
  };
  const saved = structuredClone(graph);
  const result = await new Promise<Record<string, unknown>>(
    (resolve, reject) => {
      const assessments = new Assessments(codex, (type, _, payload) => {
        if (type !== "workflow.assessed") reject(new Error(type));
        else resolve(payload);
      });
      assessments.review({ id: plan.sessionId, threadId: "t" }, plan, graph);
    },
  );
  assert.equal(author, plan.author);
  assert(input.includes(graph.artifacts[0].sha256));
  assert(!input.includes(plan.workspace));
  assert(!input.includes("internal.txt"));
  assert.equal(result.result, "unavailable");
  assert.equal(result.summary, null);
  assert.deepEqual(graph, saved);
});

test("only completed workflows can retain an evidence-only assessment", () => {
  const raw = JSON.stringify({
    result: "evidence_only",
    summary: "The recorded evidence is internally consistent.",
  });

  for (const status of [
    "completed",
    "failed",
    "cancelled",
    "interrupted",
  ] as const) {
    const assessment = decodeAssessment(raw, plan, { ...graph, status });
    assert.equal(
      assessment.result,
      status === "completed" ? "evidence_only" : "needs_review",
      `${status} workflows must not be presented as fully verified`,
    );
  }
});

test("a failed store can release assessments without a late write or another request", async () => {
  const codex = new FakeCodex();
  let calls = 0,
    writes = 0;
  let release!: (opinion: string) => void;
  const result = new Promise<string>((resolve) => {
    release = resolve;
  });
  let active: AbortSignal | undefined;
  codex.generateCandidate = async (_, __, signal) => {
    calls++;
    active = signal;
    return result;
  };
  const jobs = new Assessments(codex, () => {
    writes++;
  });
  const session = { id: plan.sessionId, threadId: "t" };
  jobs.review(session, plan, graph);
  jobs.dispose();
  assert(active?.aborted);
  release(JSON.stringify({ result: "evidence_only", summary: "late" }));
  await jobs.stop();
  jobs.review(session, plan, graph);
  assert.equal(calls, 1);
  assert.equal(writes, 0);
});

const nextTick = () => new Promise<void>((resolve) => setImmediate(resolve));
const session = { id: plan.sessionId, threadId: "t" };
test("the deadline settles local opinions while unresponsive requests still count against capacity", async (t) => {
  const deadlines: AbortController[] = [];
  t.mock.method(AbortSignal, "timeout", (ms: number) => {
    assert.equal(ms, 45000);
    const clock = new AbortController();
    deadlines.push(clock);
    return clock.signal;
  });
  const pending: Array<{ resolve: (s: string) => void; reject: () => void }> =
    [];
  const rows: Record<string, unknown>[] = [];
  const jobs = new Assessments(
    new FakeCodex(),
    (_, __, p) => rows.push(p),
    () =>
      new Promise<string>((resolve, reject) =>
        pending.push({ resolve, reject }),
      ),
  );
  const start = (runId: string) =>
    jobs.review(
      session,
      { ...plan, plannerRef: "remote" },
      { ...graph, runId },
    );
  start("a");
  start("b");
  for (const clock of deadlines) clock.abort();
  await nextTick();
  assert.deepEqual(
    rows.map((p) => [p.runId, p.result, p.summary]),
    [
      ["a", "unavailable", null],
      ["b", "unavailable", null],
    ],
  );
  start("a");
  start("c");
  assert.equal(pending.length, 2);
  assert.equal(rows[2].runId, "c");
  assert.equal(rows[2].result, "unavailable");
  const opinion = JSON.stringify({ result: "evidence_only", summary: "ok" });
  pending[0].resolve(opinion);
  pending[1].reject();
  await nextTick();
  assert.equal(rows.length, 3);
  start("d");
  pending[2].resolve(opinion);
  await nextTick();
  await jobs.stop();
  assert.deepEqual(
    rows.map((p) => p.summary),
    [null, null, null, "ok"],
  );
});

test("a completed assessment releases its slot for the next assessment", async () => {
  const pending: Array<{
    resolve: (value: string) => void;
    reject: (reason?: unknown) => void;
  }> = [];
  const rows: Record<string, unknown>[] = [];
  const jobs = new Assessments(
    new FakeCodex(),
    (_, __, payload) => rows.push(payload),
    () =>
      new Promise<string>((resolve, reject) => {
        pending.push({ resolve, reject });
      }),
  );
  const start = (runId: string) =>
    jobs.review(
      session,
      { ...plan, plannerRef: "remote" },
      { ...graph, runId },
    );

  start("a");
  start("b");
  start("c");

  assert.equal(pending.length, 2);
  assert.deepEqual(
    rows.map((row) => [row.runId, row.result]),
    [["c", "unavailable"]],
  );

  pending[0].resolve(
    JSON.stringify({ result: "evidence_only", summary: "first done" }),
  );
  await nextTick();

  start("d");
  assert.equal(pending.length, 3);
  assert.deepEqual(
    rows.map((row) => [row.runId, row.result]),
    [
      ["c", "unavailable"],
      ["a", "evidence_only"],
    ],
  );

  pending[1].resolve(
    JSON.stringify({ result: "evidence_only", summary: "second done" }),
  );
  pending[2].resolve(
    JSON.stringify({ result: "evidence_only", summary: "third done" }),
  );
  await jobs.stop();
});

test("closing during catalog lookup does not wait for it or start a late reporter", async () => {
  const instanceId = `codex:${"1".repeat(32)}`;
  const codex = Object.assign(new FakeCodex(), {
    providerInstanceId: instanceId,
  });
  let release!: () => void;
  let calls = 0;
  codex.listModels = async () => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return [{ id: "audit", name: "Audit", isDefault: true, efforts: [] }];
  };
  codex.generateCandidate = async () => {
    calls++;
    return "late";
  };
  const rows: unknown[] = [];
  const jobs = new Assessments(codex, (type, _, p) => {
    rows.push([type, p.model, p.result, p.summary]);
  });
  jobs.review(
    { ...session, providerInstance: instanceId },
    {
      ...plan,
      mainInstance: `${instanceId}:t`,
      policy: { ...defaultPolicy, reporter: { instanceId, model: "audit" } },
    },
    graph,
  );
  assert.equal(typeof release, "function");
  let closed = false;
  const closing = jobs.stop(session.id).then(() => {
    closed = true;
  });
  await nextTick();
  const beforeReturn = [...rows];
  release();
  assert(closed);
  await closing;
  await nextTick();
  assert.deepEqual(beforeReturn, [
    ["workflow.assessed", "audit", "unavailable", null],
  ]);
  assert.deepEqual(rows, beforeReturn);
  assert.equal(calls, 0);
});

test("cancelled or interrupted workflows never request opinions even with a created artifact", async () => {
  const codex = new FakeCodex();
  let calls = 0,
    writes = 0;
  codex.generateCandidate = async () => {
    calls++;
    return "unexpected";
  };
  const jobs = new Assessments(codex, () => {
    writes++;
  });
  for (const report of reportModes)
    for (const status of ["cancelled", "interrupted"] as const)
      jobs.review(
        session,
        { ...plan, policy: { ...defaultPolicy, report } },
        {
          ...graph,
          runId: `${report}-${status}`,
          status,
          artifacts: [{ ...graph.artifacts[0], action: "created" }],
        },
      );
  await jobs.stop();
  assert.equal(calls, 0);
  assert.equal(writes, 0);
});
