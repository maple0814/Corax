import test from "node:test";
import assert from "node:assert/strict";
import {
  defaultPolicy,
  isImplementation,
  isPlanView,
  isWorkflowGraph,
} from "@corax/protocol";
import { acceptsAssessment } from "../src/features/workbench/reporter-projection.js";
import { projectFlow } from "../src/features/workbench/workflow-projection.js";
import {
  reportEvidence,
  revisionEvidence,
} from "../src/features/workbench/workflow-evidence.js";
import { evidenceFixture } from "./workflow-evidence-fixture.js";

test("conflicting opinions in the retained window cannot pick a reporter by array order", () => {
  const { state, report } = evidenceFixture();
  const opinion = state.assessments![0];
  for (const conflict of [
    { ...opinion, summary: "another" },
    { ...opinion, hash: "a".repeat(64) },
  ]) {
    for (const assessments of [
      [opinion, conflict],
      [conflict, opinion],
    ]) {
      const c = { ...state, assessments };
      for (const evidence of [
        revisionEvidence(c, state.plans![0]),
        reportEvidence(c, report)!,
      ]) {
        assert(evidence.graph);
        assert.equal(evidence.assessment, undefined);
        assert.equal(evidence.assessmentMissing, true);
      }
    }
  }
});

test("missing model evidence follows the approved trigger, not the presence of a local report", () => {
  for (const failed of [true, false]) {
    const { state, rev, report } = evidenceFixture(failed);
    const opinion = { ...state.assessments![0], model: rev.author };
    state.assessments = [];
    const record = () => reportEvidence(state, report)!;
    for (const mode of ["manual", "changes", "workflow"] as const) {
      rev.policy = { ...defaultPolicy, report: mode };
      const eligible = mode === "workflow";
      state.assessments = [];
      assert.equal(record().assessmentMissing, eligible);
      assert.equal(acceptsAssessment(state, opinion), eligible);
      state.assessments = [opinion];
      assert.equal(record().assessment, eligible ? opinion : undefined);
      assert.equal(record().assessmentMissing, false);
    }
    delete rev.policy;
    assert.equal(record().assessment, opinion);
    state.assessments = [];
    assert.equal(record().assessmentMissing, false);
  }
});

test("a skipped step has no dispatch to compare: require its approved executor, description and zero elapsed time", () => {
  const { state, graph, report, rev } = evidenceFixture();
  const [first, dispatch] = state.facts!;
  state.facts = [
    first,
    dispatch,
    { ...dispatch, index: 3, state: "failed", detail: "executor_failed" },
    { ...first, index: 4, state: "failed" },
  ];
  report.status = graph.status = "failed";
  report.retries = 0;
  const [failed, skipped] = graph.nodes;
  Object.assign(failed, {
    state: "failed",
    error: "executor_failed",
    evidence: 3,
    retries: [],
  });
  Object.assign(skipped, { state: "skipped", ms: 0, evidence: 0 });
  const phase = () => projectFlow(state.plans![0], state.facts!, graph).phase;
  assert.equal(phase(), "final");
  assert.ok(reportEvidence(state, report));
  for (const change of [
    { model: "wrong" },
    { harness: "api" },
    { title: "wrong" },
    { description: "wrong" },
    { ms: 1 },
    { error: "fake_error" },
  ]) {
    graph.nodes[1] = { ...skipped, ...change };
    assert(isWorkflowGraph(graph));
    assert.equal(phase(), "incomplete");
    assert.equal(reportEvidence(state, report), undefined);
  }
  graph.nodes[1] = skipped;
  failed.error = "step_failed";
  assert.equal(phase(), "incomplete");
  failed.error = "executor_failed";
  delete rev.executors;
  assert(isPlanView(state.plans![0]));
  assert.equal(phase(), "incomplete");
  assert.equal(projectFlow(state.plans![0], []).phase, "expected");
});

test("summary matches the frozen reporter and the verified workflow, never a native turn with the same ID", () => {
  const { state, graph, report, rev } = evidenceFixture();
  assert(
    isImplementation(report) &&
      isPlanView(state.plans![0]) &&
      isWorkflowGraph(graph),
  );
  const assessment = state.assessments![0];
  assert.equal(reportEvidence(state, report)?.assessment, assessment);
  assert.equal(revisionEvidence(state, state.plans![0]).assessment, assessment);
  for (const change of [
    { model: rev.author },
    { hash: "2".repeat(64) },
    { revisionId: "other" },
    { runId: "other" },
  ]) {
    state.assessments = [{ ...assessment, ...change }];
    assert.equal(reportEvidence(state, report)?.assessment, undefined);
  }
  for (const change of [
    { source: "native" as const },
    { sessionId: "other" },
    { retries: 0 },
    { status: "failed" as const },
    { changes: 1 },
    { files: [{ ...report.files[0], step: "b", evidence: 4 }] },
  ])
    assert.equal(reportEvidence(state, { ...report, ...change }), undefined);
  for (const change of [
    { facts: state.facts!.slice(1) },
    {
      facts: [
        ...state.facts!,
        { ...state.facts!.at(-1)!, revisionId: "other" },
      ],
    },
    { plans: [] },
    { workflows: [graph, graph] },
    { workflows: [graph, { ...graph, revisionId: "other" }] },
    { workflows: [{ ...graph, changes: ["different"] }] },
  ])
    assert.equal(reportEvidence({ ...state, ...change }, report), undefined);
  for (const change of [
    {
      facts: [
        ...state.facts!,
        { ...state.facts!.at(-1)!, revisionId: "other" },
      ],
    },
    { workflows: [graph, { ...graph, revisionId: "other" }] },
  ])
    assert.equal(
      revisionEvidence({ ...state, ...change }, state.plans![0]).issue?.code,
      "graph_inconsistent",
    );
  state.facts![1].hash = "2".repeat(64);
  assert.equal(revisionEvidence(state, state.plans![0]).facts.length, 12);
  assert.equal(reportEvidence(state, report), undefined);
});

test("a workflow graph with a different revision hash cannot substantiate a report", () => {
  const { state, graph, report, rev } = evidenceFixture();
  assert.equal(graph.hash, rev.hash);
  const corrupted = { ...graph, hash: "2".repeat(64) };
  assert(isWorkflowGraph(corrupted));
  assert.equal(
    reportEvidence({ ...state, workflows: [corrupted] }, report),
    undefined,
  );
  assert.equal(
    revisionEvidence({ ...state, workflows: [corrupted] }, state.plans![0])
      .issue?.code,
    "graph_inconsistent",
  );
});
