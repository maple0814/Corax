import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { flowLinks } from "@corax/protocol";
import { renderDiagram } from "../src/orchestration/diagram-export.js";
import { locate, snapshot } from "../src/orchestration/implementation.js";
import { analyzeSource } from "../src/orchestration/source-analysis.js";
import { ApprovedFiles } from "../src/workspace/approved-files.js";
import { openFixture } from "./fixtures/runner-server.js";
import { svgConnections } from "./fixtures/svg-connections.js";

test("an awaited duplicate check can skip the batch; both exports retain failures and source rows", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  const file = "payment.ts";
  const source = `async function callback(id: string) {
  try {
    if (!valid(id) ||
        await seen(id)) return false;
    await Promise.all([
      notify(id),
      audit({ [field()]: key(id), ...meta() })
    ]);
    return true;
  } catch (error) { recover(); throw error; }
}`;
  writeFileSync(join(f.workspace, file), source);
  const inputs = new ApprovedFiles(f.workspace);
  const report = snapshot(
    inputs,
    "s",
    { id: "t", status: "completed", files: new Map() },
    [file],
  );
  assert.deepEqual(report.gaps, []);
  assert.equal(report.tests, "unknown");
  const rows = report.actions;
  assert.deepEqual(
    rows.map((r) => `${r.line} ${r.kind} ${r.to}`),
    [
      "1 entry callback",
      "3 call valid",
      "3 condition not.valid",
      "4 await seen",
      "4 condition seen",
      "4 return unknown",
      "6 call notify",
      "7 call field",
      "7 call key",
      "7 call meta",
      "7 call audit",
      "5 await Promise.all",
      "9 return unknown",
      "10 catch error",
      "10 call recover",
      "10 throw error",
    ],
  );
  for (const [i, row] of rows.entries())
    assert.equal(locate(inputs, report, i), source.split("\n")[row.line - 1]);
  const links = flowLinks(rows);
  assert(!links.some((l) => [5, 12, 15].includes(l.start)));
  const flow = renderDiagram(report, "flow", "mmd");
  const svg = renderDiagram(report, "flow", "svg");
  const paths = svgConnections(svg, "flow");
  for (const edge of [
    "N2 -->|yes| N5",
    "N2 -->|no| N3",
    "N4 -->|yes| N5",
    "N4 -->|no| N6",
    ...[1, 3, 6, 7, 8, 9, 10, 11].map((i) => `N${i} -->|error| N13`),
  ]) {
    assert(flow.split("\n").includes(edge), edge);
    assert(paths.includes(edge), edge);
  }
  const seq = renderDiagram(report, "sequence", "mmd");
  const drawing = renderDiagram(report, "sequence", "svg");
  assert.match(seq, /P1->>P3: 4 await F1 L4/);
  assert.match(seq, /P1->>P9: 12 await F1 L5/);
  assert.deepEqual(
    svgConnections(drawing, "sequence"),
    seq
      .split("\n")
      .filter((s) => s.includes(":"))
      .map((s) => s.split(":")[0]),
  );
  for (const out of [seq, drawing, flow, svg])
    assert.doesNotMatch(
      out,
      /payment|callback|seen|notify|audit|Promise|recover/,
    );
  writeFileSync(join(f.workspace, file), source.replace("seen", "lookup"));
  assert.throws(() => locate(inputs, report, 3), /source_stale/);
});

test("negated waits respect mixed guards; unsupported arguments cannot become mandatory", () => {
  const rows = analyzeSource(
    "async function run(){if ((ok() || await fallback()) && !(await db.seen(id))) pay(); finish();}",
    0,
    "a.js",
    () => assert.fail("unexpected partial analysis"),
  );
  assert.deepEqual(
    rows.filter((r) => r.kind === "condition").map((r) => r.to),
    ["ok", "fallback", "not.db.seen"],
  );
  const edges = flowLinks(rows);
  for (const [start, label, end] of [
    [2, "yes", 5],
    [4, "no", 8],
    [6, "yes", 7],
    [6, "no", 8],
  ])
    assert(
      edges.some(
        (l) => l.start === start && l.label === label && l.end === end,
      ),
    );
  for (const expr of [
    "await optional?.()",
    "await seen(build())",
    "await (a || b())",
  ]) {
    let partial = false;
    const limited = analyzeSource(
      `async function run(){if (ok && ${expr}) pay();}`,
      0,
      "a.js",
      () => {
        partial = true;
      },
    );
    assert(partial);
    assert.deepEqual(
      limited.map((r) => r.kind),
      ["entry", "condition", "call"],
    );
  }
});

test("sparse arrays, spreads and computed keys do not execute object methods or callbacks", () => {
  let partial = false;
  const rows = analyzeSource(
    `submit([, ...more(), { [key()]() { hidden(); }, get value(){ notRead(); }, cb: () => later(), data: load() }]);`,
    0,
    "batch.js",
    () => {
      partial = true;
    },
  );
  assert(partial);
  assert.deepEqual(
    rows.map((r) => r.to),
    ["more", "key", "load", "submit"],
  );
  assert.throws(
    () => analyzeSource(`send([${"part(),".repeat(180)}])`, 0, "a.js"),
    /source_limit/,
  );
});
