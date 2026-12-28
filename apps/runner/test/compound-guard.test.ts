import assert from "node:assert/strict";
import { test } from "node:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { flowLinks, isImplementation, type Behavior } from "@corax/protocol";
import { analyzeSource } from "../src/orchestration/source-analysis.js";
import { snapshot, locate } from "../src/orchestration/implementation.js";
import { renderDiagram } from "../src/orchestration/diagram-export.js";
import { ApprovedFiles } from "../src/workspace/approved-files.js";
import { openFixture } from "./fixtures/runner-server.js";

// Walk the exported graph for a fixed set of truth values. No source is run.
function calls(rows: Behavior[], truth: string, start = 0) {
  const path: string[] = [];
  const links = flowLinks(rows);
  let i: number | undefined = start;
  while (i !== undefined) {
    const row: Behavior = rows[i];
    if (row.kind === "call") path.push(row.to);
    const label =
      row.kind === "condition"
        ? truth.includes(row.to)
          ? "yes"
          : "no"
        : "next";
    const edges = links.filter((l) => l.start === i && l.label === label);
    assert(edges.length <= 1);
    i = edges[0]?.end;
  }
  return path.join(" ");
}

test("compound tests short circuit into just one branch, including mixed groups and ternaries", () => {
  const inputs = [
    [
      "(a() || b()) && (c() || d())",
      (a: boolean, b: boolean, c: boolean, d: boolean) => (a || b) && (c || d),
    ],
    [
      "a() && b() || c() && d()",
      (a: boolean, b: boolean, c: boolean, d: boolean) => (a && b) || (c && d),
    ],
    [
      "a() && (b() || c()) && d()",
      (a: boolean, b: boolean, c: boolean, d: boolean) => a && (b || c) && d,
    ],
  ] as const;
  for (const [expr, expected] of inputs) {
    for (const source of [
      `if (${expr}) pay(); else deny(); finish();`,
      `(${expr}) ? pay() : deny(); finish();`,
    ]) {
      const rows = analyzeSource(source, 0, "test.ts", () =>
        assert.fail("partial"),
      );
      assert.equal(rows.filter((r) => r.kind === "call").length, 7);
      for (let bits = 0; bits < 16; bits++) {
        const values = [..."abcd"].filter((_, i) => bits & (1 << i)).join("");
        const accepted = expected(
          !!(bits & 1),
          !!(bits & 2),
          !!(bits & 4),
          !!(bits & 8),
        );
        assert(
          calls(rows, values).endsWith(
            accepted ? " pay finish" : " deny finish",
          ),
          `${expr} ${bits}`,
        );
      }
    }
  }
  const rows = analyzeSource(
    "if ((a() || b()) && c()) pay(); finish();",
    0,
    "test.js",
  );
  assert.equal(calls(rows, "ac"), "a c pay finish");
  assert.equal(calls(rows, "b"), "a b c finish");
  assert.equal(calls(rows, "c"), "a b finish");
  const empty = analyzeSource(
    "if (a() && b()) {} else deny(); finish();",
    0,
    "test.js",
  );
  assert.equal(calls(empty, "a"), "a b deny finish");
  assert.equal(calls(empty, "ab"), "a b finish");
  const chained = analyzeSource("a() && b() && pay(); finish();", 0, "test.js");
  assert.equal(calls(chained, "b"), "a finish");
  assert.equal(calls(chained, "ab"), "a b pay finish");
});

test("guard jumps stay within a function and survive an earlier file, caught failures and redacted export", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  const paths = ["entry.js", "callback.js"];
  writeFileSync(join(f.workspace, paths[0]), "start();");
  writeFileSync(
    join(f.workspace, paths[1]),
    `function callback(ok) {
    try { if (ok &&\n verify()) pay(); else deny(); } catch(e) { recover(); }
    finish();
  }`,
  );
  const inputs = new ApprovedFiles(f.workspace);
  const report = snapshot(
    inputs,
    "s",
    { id: "turn", status: "completed", files: new Map() },
    paths,
  );
  assert(isImplementation(report));
  assert.deepEqual(report.gaps, []);
  assert.equal(calls(report.actions, "", 1), "deny finish");
  assert.match(locate(inputs, report, 2), /if/);
  assert.match(locate(inputs, report, 4), /verify/);
  const text = renderDiagram(report, "flow", "mmd");
  assert.match(text, /N2 -->\|no\| N6/);
  assert.match(text, /N3 -->\|error\| N8/);
  assert.doesNotMatch(text, /callback|pay|verify|deny/);
  const svg = renderDiagram(report, "flow", "svg");
  assert.equal(svg.match(/>no<\/text>/g)?.length, 2);
  const jump = report.actions[2].shortcut!;
  for (const patch of [
    { when: "both" },
    { mode: "call" },
    { offset: 0 },
    { offset: 1 },
    { offset: 1.5 },
    { offset: 180 },
    { offset: -1 },
    { extra: 0 },
  ]) {
    const copy = structuredClone(report);
    Object.assign(copy.actions[2].shortcut!, patch);
    assert(!isImplementation(copy));
  }
  for (const patch of [
    { from: "other" },
    { file: 0 },
    { depth: 0 },
    { kind: "return" },
  ]) {
    const copy = structuredClone(report);
    Object.assign(copy.actions[3], patch);
    assert(!isImplementation(copy));
  }
  jump.when = "yes";
  assert(isImplementation(report));
  assert.throws(() => locate(inputs, report, 2), /source_stale/);
  delete report.actions[2].shortcut;
  assert(isImplementation(report));
  assert.match(renderDiagram(report, "flow", "mmd"), /N2 -->\|no\| N3/);
  assert.throws(() => locate(inputs, report, 2), /source_stale/);
  report.actions = analyzeSource("if ((a || b) && c) pay();", 0, "entry.js");
  assert(isImplementation(report));
  report.actions[0].shortcut!.when = "no";
  assert(!isImplementation(report));
});

test("ambiguous guards remain partial and never make a potentially skipped call mandatory", () => {
  for (const expr of [
    "a ?? check()",
    "a && obj?.check()",
    "a || check(f())",
    "!(a || check())",
  ]) {
    let partial = false;
    const rows = analyzeSource(`if (${expr}) take();`, 0, "a.ts", () => {
      partial = true;
    });
    assert(partial && !rows.some((r) => r.kind === "call" && r.to === "check"));
    assert.equal(rows.filter((r) => r.kind === "condition").length, 1);
  }
  assert.throws(
    () => analyzeSource(`if (${"a && ".repeat(34)}b) pay();`, 0, "a.ts"),
    /source_limit/,
  );
  let nested = false;
  const rows = analyzeSource(
    "function f(){if(a&&b){function g(){other()} pay()}else deny();finish()}",
    0,
    "a.js",
    () => {
      nested = true;
    },
  );
  assert(nested);
  assert.equal(calls(rows, "ab"), "pay finish");
  assert.equal(calls(rows, "b"), "deny finish");
});
