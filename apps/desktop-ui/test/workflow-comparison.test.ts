import test from "node:test";
import assert from "node:assert/strict";
import { isWorkflowGraph, type WorkflowDifference } from "@corax/protocol";
import {
  reportEvidence,
  revisionEvidence,
} from "../src/features/workbench/workflow-evidence.js";
import { projectFlow } from "../src/features/workbench/workflow-projection.js";
import { comparisonFixture } from "./workflow-comparison-fixture.js";

function check(
  { state, report, graph }: ReturnType<typeof comparisonFixture>,
  expected: boolean | undefined,
) {
  const view = state.plans!.at(-1)!;
  const record = revisionEvidence(state, view);
  assert(isWorkflowGraph(graph));
  assert.equal(projectFlow(view, record.facts, record.graph).final, graph);
  assert.equal(record.comparisonVerified, expected);
  const evidence = reportEvidence(state, report);
  assert.equal(evidence?.graph, graph);
  assert.equal(evidence.assessment?.summary, "fixture-opinion");
  assert.equal(evidence.comparisonVerified, expected);
}

test("only the graph committed before this start can substantiate a saved workflow comparison", () => {
  check(comparisonFixture(), true);
  check(comparisonFixture("after"), false);
  check(comparisonFixture("unrelated"), false);
  const f = comparisonFixture();
  for (const previousRunId of ["missing", f.graph.runId]) {
    f.graph.comparison = { previousRunId, steps: [] };
    check(f, false);
  }
  delete f.graph.comparison;
  check(f, undefined);
});

test("a trimmed, duplicated or conflicting previous run invalidates only the comparison", () => {
  const f = comparisonFixture();
  const { state, graph, previous } = f;
  for (const change of [
    { plans: state.plans!.slice(1) },
    { workflows: [graph] },
    { workflows: [previous, previous, graph] },
    { facts: state.facts!.slice(1) },
    { runGaps: [previous.revisionId] },
    { comparisonBases: [] },
    {
      workflowIssues: [
        {
          runId: previous.runId,
          revisionId: previous.revisionId,
          hash: previous.hash,
          code: "graph_inconsistent" as const,
        },
      ],
    },
  ])
    check({ ...f, state: { ...state, ...change } }, false);
  f.rev.workspace = state.plans![0].review!.workspace = "other";
  check(f, false);
  f.rev.workspace = state.plans![0].review!.workspace = "fixture";
  f.rev.sessionId = state.plans![0].review!.sessionId = "elsewhere";
  check(f, false);
});

test("the saved step changes must match both final snapshots; never invent omitted differences", () => {
  const f = comparisonFixture();
  f.rev.draft.steps[0].title = f.previous.nodes[0].title = "earlier step";
  const correct: WorkflowDifference["steps"][number] = {
    stepId: "a",
    fields: ["description"],
  };
  const incorrect: WorkflowDifference["steps"][] = [
    [],
    [{ stepId: "b", fields: ["description"] }],
    [{ stepId: "a", fields: ["retries"] }],
    [correct, correct],
    [{ stepId: "a", fields: ["description", "description"] }],
  ];
  for (const steps of incorrect) {
    f.graph.comparison!.steps = steps;
    check(f, false);
    assert.equal(f.graph.comparison!.steps, steps);
  }
  f.graph.comparison!.steps = [correct];
  check(f, true);
  f.previous.nodes[0].retries = [];
  check(f, false);
});
