import assert from "node:assert/strict";
import { test } from "node:test";
import { nativeReportFixture } from "./native-report-fixture.js";
import { nativeTestTrace } from "../src/features/workbench/native-test-trace.js";

function sample() {
  const { before, after } = nativeReportFixture();
  const report = before.implementations![0];
  const original = before.activities.find(
    (a) => a.execution?.itemId === "tool-0",
  )!;
  const execution = original.execution!;
  const main = before.instances![0];
  return { before, after, report, original, execution, main };
}

test("a zero exit retains the original command output on an interrupted turn, never a later turn's output", () => {
  const { before, after, report, main } = sample();
  assert.equal(nativeTestTrace(after, report)[0].preview, undefined);
  main.state = report.status = "interrupted";
  assert.equal(
    nativeTestTrace(before, report)[0].preview?.output,
    "first-only",
  );
  assert.deepEqual(
    nativeTestTrace({ ...before, sessionId: "another" }, report),
    [],
  );
  assert.deepEqual(
    nativeTestTrace(before, { ...report, tests: "unknown" }),
    [],
  );
  assert.deepEqual(
    nativeTestTrace(before, { ...report, source: "workflow" }),
    [],
  );
});

test("the same command may fail and then succeed; both previews stay on their own completion sequence", () => {
  const { before, report, original, execution } = sample();
  if (execution.tool.kind !== "command" || report.tests === "unknown")
    assert.fail();
  const failed = {
    ...original,
    id: "earlier",
    execution: {
      ...execution,
      itemId: "other",
      firstSeq: 2,
      statusSeq: 2,
      output: "failed-only",
      truncated: true,
      tool: { ...execution.tool, status: "failed" as const, exitCode: 1 },
    },
  };
  before.activities = [original, failed];
  execution.firstSeq = 3;
  report.tests.unshift({ seq: 2, path: "verify.test.js", exitCode: 1 });
  assert.deepEqual(
    nativeTestTrace(before, report).map(({ preview }) => [
      preview?.output,
      preview?.truncated,
    ]),
    [
      ["failed-only", true],
      ["first-only", false],
    ],
  );
  failed.execution.tool.exitCode = 0;
  assert.equal(nativeTestTrace(before, report)[0].preview, undefined);
});

test("clipped, ambiguous or inconsistent activity does not replace the saved receipt", () => {
  const { before, report, main, original, execution } = sample();
  const trace = () => nativeTestTrace(before, report)[0];
  assert.equal(trace().preview?.itemId, "tool-0");
  for (const activities of [[], [original, original]])
    assert.equal(
      nativeTestTrace({ ...before, activities }, report)[0].preview,
      undefined,
    );
  for (const alt of [
    { ...main, state: "failed" as const },
    { ...main, api: true },
    { ...main, firstSeq: 2 },
    { ...main, nativeReceipt: { start: 1, end: 4 } },
    { ...main, nativeReceipt: { start: 1 } },
    { ...main, nativeReceipt: { start: 1, end: 37, compact: true as const } },
  ])
    assert.equal(
      nativeTestTrace({ ...before, instances: [alt] }, report)[0].preview,
      undefined,
    );
  assert.equal(
    nativeTestTrace({ ...before, instances: [main, main] }, report)[0].preview,
    undefined,
  );
  if (execution.tool.kind !== "command") assert.fail();
  const tool = execution.tool;
  for (const alt of [
    { turnId: "another" },
    { firstSeq: 1 },
    { statusSeq: 5 },
    { tool: { ...tool, command: "node --test other.test.js" } },
    { tool: { ...tool, truncated: true } },
    { tool: { ...tool, status: "failed" as const } },
    { tool: { ...tool, exitCode: 1 } },
  ]) {
    original.execution = { ...execution, ...alt };
    assert.deepEqual(trace(), {
      test: { seq: 4, path: "verify.test.js", exitCode: 0 },
      preview: undefined,
    });
  }
});

test("test order uses file completions in the same snapshot, never the later retest or a workflow index", () => {
  const { before, after, report } = sample();
  const file = (path: string, evidence: number | null) => ({
    path,
    digest: "a".repeat(64),
    step: null,
    evidence,
  });
  const later = [file("guard.js", 8), file("notify.js", 8)];
  report.files = [
    file("before.js", 3),
    file("equal.js", 4),
    file("unknown.js", null),
    ...later,
    { ...file("workflow.js", 9), step: "guard" },
  ];
  report.tests = [
    { seq: 4, path: "verify.test.js", exitCode: 0 },
    { seq: 9, path: "verify.test.js", exitCode: 1 },
  ];
  for (const state of [before, after, { ...after, instances: [] }]) {
    const [first, again] = nativeTestTrace(state, report);
    assert.deepEqual(first.laterFiles, later);
    assert.equal(again.laterFiles, undefined);
    assert.equal(first.test.exitCode, 0);
  }
  assert.equal(
    nativeTestTrace(before, { ...report, files: [file("future.js", 37)] })[0]
      .laterFiles,
    undefined,
  );
  assert.equal(
    nativeTestTrace(before, { ...report, files: [] })[0].laterFiles,
    undefined,
  );
});
