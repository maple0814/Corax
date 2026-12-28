import assert from "node:assert/strict";
import { test } from "node:test";
import type { Implementation, RunFact } from "@corax/protocol";
import type { Instance } from "../src/features/workbench/agent-projection.js";
import { instanceDiagrams } from "../src/features/workbench/instance-diagram.js";
import { artifactAttemptFixture } from "./artifact-attempt-fixture.js";

function fixture() {
  const { state, report } = artifactAttemptFixture();
  const instances = state.instances!;
  const creator = instances.find((row) => row.thread === "second")!;
  const verifier = instances.find((row) => row.role === "local")!;
  const receipt = creator.files!.find((f) => f.state === "created")!;
  const links = (row: Instance) => instanceDiagrams(state, "fixture", row);
  return { state, report, instances, creator, verifier, receipt, links };
}

test("read-only history locates creation and checksum separately, never intent, sibling or first retry", () => {
  const { instances, creator, verifier, report, links } = fixture();
  assert.deepEqual([...links(creator)], [[12, { report, node: 0 }]]);
  assert.deepEqual([...links(verifier)], [[15, { report, node: 0 }]]);
  for (const row of instances.filter((i) => i !== creator && i !== verifier)) {
    row.files = creator.files;
    assert.equal(links(row).size, 0);
  }
  creator.files = creator.files!.filter((f) => f.state === "intent");
  assert.equal(links(creator).size, 0);
});

test("the newest verifiable snapshot wins by event order, at the first action for this file", () => {
  const { state, report, creator, links } = fixture();
  const other = {
    ...report.files[0],
    path: "other.js",
    step: null,
    evidence: null,
  };
  const earlierClock: Implementation = {
    ...report,
    id: "newer",
    createdAt: "2025-01-01T00:00:00Z",
    files: [other, report.files[0]],
    actions: [
      report.actions[0],
      ...[18, 42].map((line) => ({ ...report.actions[0], line, file: 1 })),
    ],
  };
  state.implementations = [
    report,
    earlierClock,
    { ...earlierClock, id: "other-file-only", actions: report.actions },
    { ...report, id: "unrelated", basis: "other" },
    { ...report, id: "native", source: "native" },
    { ...report, id: "invalid", changes: 0 },
    { ...report, id: "collision" },
    { ...report, id: "collision", source: "native" },
  ];
  const position = links(creator).get(12)!;
  assert.equal(position.report, earlierClock);
  assert.equal(position.node, 1);
  state.implementations = state.implementations.slice(2);
  assert.equal(links(creator).size, 0);
});

test("no fallback across project, group, dropped instances, duplicated revisions, missing approval or journal gaps", () => {
  const { state, report, instances, creator } = fixture();
  assert.equal(instanceDiagrams(state, "another", creator).size, 0);
  assert.equal(instanceDiagrams(state, "fixture", { ...creator }).size, 0);
  const plan = state.plans![0];
  for (const change of [
    { sessionId: "other" },
    { threadId: undefined },
    { implementations: [{ ...report, sessionId: "other" }] },
    { instances: instances.filter((row) => row !== creator) },
    { instances: [...instances, creator] },
    { plans: [plan, { ...plan }] },
    { plans: [{ ...plan, review: undefined }] },
    { facts: state.facts!.filter((f) => f.index !== 11) },
    { runGaps: [plan.revision.revisionId] },
    { workflows: [] },
  ])
    assert.equal(
      instanceDiagrams({ ...state, ...change }, "fixture", creator).size,
      0,
    );
});

test("stale remote binding or unfinished instance cannot take the independent validator's link", () => {
  for (const change of [
    { thread: "first", turn: "one" },
    { end: undefined },
    { model: "other" },
  ]) {
    const { creator, verifier, links } = fixture();
    Object.assign(creator, change);
    assert.equal(links(creator).size, 0);
    assert.ok(links(verifier).has(15));
  }
});

test("a conflicting or repeated receipt cannot locate a node even with the same terminal instance", () => {
  const { creator, receipt, links } = fixture();
  creator.files = [receipt, { ...receipt }];
  assert.equal(links(creator).size, 0);
  const conflicts: Partial<RunFact>[] = [
    { state: "verified" },
    { index: 15 },
    { stepId: "b" },
    { attempt: 1 },
    { identity: "replacement" },
    { runId: "other" },
    { revisionId: "other" },
    { hash: "2".repeat(64) },
    { file: "other.js" },
    { sha256: "0".repeat(64) },
  ];
  for (const change of conflicts) {
    creator.files = [{ ...receipt, ...change }];
    assert.equal(links(creator).size, 0);
  }
});
