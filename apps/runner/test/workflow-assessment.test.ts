import assert from "node:assert/strict";
import test from "node:test";
import { isWorkflowGraph, type WorkflowGraph } from "@corax/protocol";
import { FakeCodex } from "./fixtures/runner-server.js";
import { revise } from "../src/domain/plan/admission.js";
import { Assessments } from "../src/orchestration/assessment.js";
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
