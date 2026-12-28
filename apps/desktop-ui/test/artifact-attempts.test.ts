import { diagramFollowup } from "../src/features/workbench/diagram-followup.js";
import { translate } from "../src/i18n/index.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { artifactAttemptFixture } from "./artifact-attempt-fixture.js";
import { artifactAttempts } from "../src/features/workbench/artifact-attempts.js";
import { reportEvidence } from "../src/features/workbench/workflow-evidence.js";

test("a file links to the exact producing retry and independent checksum; the first attempt is available only in the run", () => {
  const { state, report } = artifactAttemptFixture();
  const record = reportEvidence(state, report)!;
  assert.equal(record.nodes[0].attempts.length, 2);
  assert.deepEqual(
    artifactAttempts(record, report.files[0]).map(
      ({ action, index, attempt }) => [
        action,
        index,
        attempt.evidence,
        attempt.target,
      ],
    ),
    [
      ["created", 12, 13, { key: "run:a:2" }],
      ["verified", 15, 16, { key: "run:c:1" }],
    ],
  );
  const plain = {
    path: "manual.js",
    step: null,
    evidence: null,
    digest: report.files[0].digest,
  };
  assert.deepEqual(artifactAttempts(record, plain), []);
});

test("a workflow report cannot omit a confirmed source receipt unless it declares a partial source", () => {
  const { state, report } = artifactAttemptFixture();
  const omitted = {
    ...report,
    files: [],
    actions: [],
    gaps: [],
  };
  assert.equal(reportEvidence(state, omitted), undefined);

  const partial = {
    ...omitted,
    gaps: ["source_partial" as const],
  };
  assert(reportEvidence(state, partial));
});

test("only partial analysis can omit a confirmed source, even with another gap", () => {
  const { state, report } = artifactAttemptFixture();
  const omitted = { ...report, files: [], actions: [] };
  for (const gap of ["source_limit", "source_missing", "source_stale"] as const)
    assert.equal(reportEvidence(state, { ...omitted, gaps: [gap] }), undefined);
});

test("partial analysis still distinguishes the creator, verifier and manual source", () => {
  const { state, report } = artifactAttemptFixture();
  const file = report.files[0];
  const bind = (entry: typeof file) =>
    reportEvidence(state, {
      ...report,
      files: [entry],
      gaps: ["source_partial"],
    });
  assert(bind(file));
  assert.equal(bind({ ...file, step: "c" }), undefined);
  assert.equal(bind({ ...file, evidence: 15 }), undefined);
  assert.equal(bind({ ...file, digest: "0".repeat(64) }), undefined);
  const manual = { ...file, path: "manual.js", step: null, evidence: null };
  assert(bind(manual));
  assert.equal(bind({ ...manual, step: file.step }), undefined);
  assert.equal(bind({ ...manual, evidence: file.evidence }), undefined);
  assert.equal(bind({ ...file, path: manual.path }), undefined);
});

test("invalid or incomplete receipts cannot borrow the sibling, a previous attempt or a same-name file", () => {
  const { state, report, graph } = artifactAttemptFixture();
  const creator = state.instances!.find((x) => x.thread === "second")!;
  for (const rows of [
    state.instances!.filter((x) => x !== creator),
    [...state.instances!, creator],
    state.instances!.map((x) =>
      x === creator ? { ...x, thread: "first", turn: "one" } : x,
    ),
  ]) {
    const record = reportEvidence({ ...state, instances: rows }, report)!;
    assert.deepEqual(
      artifactAttempts(record, report.files[0]).map((x) => x.attempt.target),
      ["unavailable", { key: "run:c:1" }],
    );
  }
  for (const file of [
    { digest: "0".repeat(64) },
    { step: "c", evidence: 15 },
    { path: "manual.js" },
    { evidence: 13 },
  ])
    assert.equal(
      reportEvidence(state, {
        ...report,
        files: [{ ...report.files[0], ...file }],
      }),
      undefined,
    );
  for (const index of [7, 9, 11, 12, 15])
    assert.equal(
      reportEvidence(
        { ...state, facts: state.facts!.filter((f) => f.index !== index) },
        report,
      ),
      undefined,
    );
  graph.artifacts[0].action = "unconfirmed";
  assert.equal(reportEvidence(state, report), undefined);
});

test("a revision draft cites the original file receipt even after a retry and independent verification", () => {
  const { state, report } = artifactAttemptFixture();
  const record = reportEvidence(state, report)!;
  for (const lang of ["zh-CN", "en-US"] as const) {
    const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);
    const draft = diagramFollowup(
      t,
      report,
      0,
      { id: report.id, node: 0, decision: "missing" },
      record,
    );
    assert(draft.startsWith(t("diagramDraft_missing")));
    assert(
      draft.endsWith(
        lang === "zh-CN"
          ? `运行 ${report.basis} · 步骤 1 · 第 2 次尝试 · 文件创建回执 #12`
          : `Run ${report.basis} · Step 1 · Attempt 2 · File creation receipt #12`,
      ),
    );
    assert.doesNotMatch(draft, /Create service|Verify service|#13|#15|#16/);
    for (const other of [
      { ...report, basis: "elsewhere" },
      { ...report, source: "native" as const },
      ...[
        { evidence: 11 },
        { evidence: 15 },
        { digest: "0".repeat(64) },
        { step: null, evidence: null },
      ].map((change) => ({
        ...report,
        files: [{ ...report.files[0], ...change }],
      })),
    ])
      assert.equal(
        diagramFollowup(t, other, 0, undefined, record),
        diagramFollowup(t, other, 0),
      );
  }
});
