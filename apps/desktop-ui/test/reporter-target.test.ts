import test from "node:test";
import assert from "node:assert/strict";
import { reportEvidence } from "../src/features/workbench/workflow-evidence.js";
import { comparisonFixture } from "./workflow-comparison-fixture.js";
import { evidenceFixture } from "./workflow-evidence-fixture.js";

test("an independent assessment links only to its own bound and settled reporter, including unavailable after binding", () => {
  for (const outcome of ["success", "unavailable"] as const) {
    const { state, report, graph } = comparisonFixture("after", outcome);
    state.threadId = "root";
    const row = state.instances!.find((r) => r.role === "reporter")!;
    const others = state.instances!.filter((r) => r !== row);
    const bound = row.reporter!;
    const opinion = state.assessments![0];
    assert.equal(
      opinion.result,
      outcome === "success" ? "needs_review" : "unavailable",
    );
    const sibling = {
      ...row,
      key: "reporter:other",
      reporter: { ...bound, runId: "other", nativeThread: "other" },
      thread: "other",
    };
    const check = (instances: typeof others) => {
      const evidence = reportEvidence({ ...state, instances }, report)!;
      assert.equal(evidence.graph, graph);
      assert.equal(evidence.assessment, opinion);
      return evidence.reporter;
    };
    assert.deepEqual(check([...others, sibling, row]), {
      key: `reporter:${graph.runId}`,
      firstSeq: row.firstSeq,
    });
    for (const rows of [
      others,
      [sibling],
      [row, row],
      [row, { ...row, key: "duplicate" }],
      [row, { ...sibling, key: row.key }],
    ])
      assert.equal(check(rows), "unverified");
    for (const change of [
      { firstSeq: undefined },
      { firstSeq: row.observationSeq },
      { end: undefined },
      { reporterResult: undefined },
      { role: "main" as const },
      { thread: "root" },
      { turn: "wrong" },
      { reporterInstanceId: `codex:${"9".repeat(32)}` },
      { model: "other" },
      { output: "not the opinion" },
      ...[
        { revisionId: "other" },
        { hash: "3".repeat(64) },
        { model: "other" },
        { nativeThread: "other" },
        { nativeTurn: "other" },
      ].map((patch) => ({ reporter: { ...bound, ...patch } })),
    ])
      assert.equal(check([...others, { ...row, ...change }]), "unverified");
  }
});

test("a detached reporter, an unavailable model before binding and an author template cannot invent a link", () => {
  const detached = comparisonFixture("before", "detached");
  detached.state.threadId = "root";
  const record = reportEvidence(detached.state, detached.report)!;
  assert(record.assessmentMissing && !record.assessment && !record.reporter);
  const { state, report, rev } = evidenceFixture();
  state.threadId = "root";
  const assessment = state.assessments![0];
  state.assessments = [{ ...assessment, result: "unavailable", summary: null }];
  assert.equal(reportEvidence(state, report)?.reporter, "unverified");
  delete rev.policy!.reporter;
  state.assessments = [{ ...assessment, model: rev.author }];
  const legacy = reportEvidence(state, report)!;
  assert.equal(legacy.assessment, state.assessments[0]);
  assert.equal(legacy.reporter, undefined);
});
