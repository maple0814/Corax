import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { flowLinks, isImplementation, sequenceLayout } from "@corax/protocol";
import { renderDiagram } from "../src/orchestration/diagram-export.js";
import {
  locate,
  snapshot,
  type Basis,
} from "../src/orchestration/implementation.js";
import { analyzeSource } from "../src/orchestration/source-analysis.js";
import { ApprovedFiles, checksum } from "../src/workspace/approved-files.js";
import { openFixture } from "./fixtures/runner-server.js";
import { svgConnections } from "./fixtures/svg-connections.js";

const source = `async function run() {
  try { return await primary(); }
  catch (err) { return await fallback(); }
  finally {
    await release();
  }
  unreachable();
}`;
const basis = {
  id: "t",
  status: "completed" as const,
  files: new Map<string, number>(),
};

test("both returns and failed fallback reach cleanup before replying; exports and source positions survive file offsets", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  writeFileSync(join(f.workspace, "first.js"), "start();");
  writeFileSync(join(f.workspace, "second.ts"), source);
  const inputs = new ApprovedFiles(f.workspace);
  const report = snapshot(inputs, "s", basis, ["first.js", "second.ts"]);
  assert.deepEqual(report.gaps, []);
  assert.deepEqual(
    report.actions.map((a) => a.kind),
    [
      "call",
      "entry",
      "await",
      "return",
      "catch",
      "await",
      "return",
      "finally",
      "await",
      "resume",
      "call",
    ],
  );
  for (const [i, a] of report.actions.entries())
    if (i)
      assert.equal(locate(inputs, report, i), source.split("\n")[a.line - 1]);
  const flow = renderDiagram(report, "flow", "mmd");
  const svg = renderDiagram(report, "flow", "svg");
  const edges = [
    "N1 -->|next| N2",
    "N2 -->|error| N4",
    "N2 -->|next| N3",
    "N3 -->|cleanup| N7",
    "N4 -->|next| N5",
    "N5 -->|error| N7",
    "N5 -->|next| N6",
    "N6 -->|cleanup| N7",
    "N7 -->|next| N8",
    "N8 -->|next| N9",
  ];
  assert.deepEqual(
    flow.split("\n").filter((l) => l.includes("-->")),
    edges,
  );
  assert.deepEqual(svgConnections(svg, "flow"), edges);
  const seq = renderDiagram(report, "sequence", "mmd");
  const drawing = renderDiagram(report, "sequence", "svg");
  const { messages, names } = sequenceLayout(report.actions);
  for (const i of [3, 6]) assert.equal(messages[i].from, messages[i].to);
  assert.equal(names[messages[8].to], "release");
  assert.equal(names[messages[9].to], "caller");
  assert(messages[9].reply);
  assert.deepEqual(
    svgConnections(drawing, "sequence"),
    seq
      .split("\n")
      .filter((l) => l.includes(":"))
      .map((l) => l.split(":")[0]),
  );
  for (const output of [seq, drawing, flow, svg])
    assert.doesNotMatch(
      output,
      /first\.js|second\.ts|primary|fallback|release|unreachable/,
    );
  const stale = structuredClone(report);
  delete stale.actions[3].trap;
  assert.throws(() => locate(inputs, stale, 3), /source_stale/);
  for (const [i, change] of [
    [1, { trap: 7 }],
    [2, { trap: 7 }],
    [3, { trap: 4 }],
    [3, { trap: 9 }],
    [3, { file: 0 }],
    [3, { trap: 2 }],
    [5, { kind: "entry" }],
    [6, { from: "other" }],
    [7, { kind: "call" }],
    [8, { depth: 0 }],
    [9, { kind: "call" }],
    [9, { line: 1 }],
  ] as const) {
    const invalid = structuredClone(report);
    Object.assign(invalid.actions[i], change);
    assert(!isImplementation(invalid), JSON.stringify([i, change]));
  }
});

test("explicit source subsets are marked partial when confirmed source receipts are omitted", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  writeFileSync(join(f.workspace, "first.js"), "first();");
  writeFileSync(join(f.workspace, "second.js"), "second();");
  const inputs = new ApprovedFiles(f.workspace);
  const graph = {
    runId: "run",
    revisionId: "revision",
    hash: "a".repeat(64),
    status: "completed",
    generatedAt: new Date().toISOString(),
    nodes: [
      {
        stepId: "step-a",
        title: "step",
        description: "step",
        dependsOn: [],
        model: "model",
        harness: "harness",
        state: "succeeded",
        ms: 0,
        retries: [],
        evidence: 1,
        error: null,
      },
    ],
    artifacts: [
      {
        file: "first.js",
        sha256: checksum("first();"),
        stepId: "step-a",
        action: "created",
        index: 1,
      },
      {
        file: "second.js",
        sha256: checksum("second();"),
        stepId: "step-a",
        action: "created",
        index: 2,
      },
      {
        file: "notes.md",
        sha256: checksum("workflow note"),
        stepId: "step-a",
        action: "created",
        index: 3,
      },
    ],
    changes: [],
    commands: [],
    tests: [],
  } satisfies NonNullable<Basis["graph"]>;
  const base = {
    id: "run",
    status: "completed" as const,
    files: new Map(),
    graph,
  };
  const partial = snapshot(inputs, "s", base, ["first.js"]);
  assert(partial.gaps.includes("source_partial"));
  const complete = snapshot(inputs, "s", base, ["first.js", "second.js"]);
  assert(!complete.gaps.includes("source_partial"));
});

test("normal completion can continue but a throw and an overriding return cannot bypass finally", () => {
  const edges = (body: string) => {
    const rows = analyzeSource(
      `function run(){${body} after();}`,
      0,
      "x.js",
      () => assert.fail("partial"),
    );
    return flowLinks(rows).map(
      ({ start, label, end }) => `${start} ${label} ${end}`,
    );
  };
  assert.deepEqual(edges("try {save()} finally {release()}"), [
    "0 next 1",
    "1 always 2",
    "2 next 3",
    "3 next 4",
    "4 normal 5",
  ]);
  assert.deepEqual(edges("try {throw e} finally {return close()}"), [
    "0 next 1",
    "1 error 2",
    "2 next 3",
    "3 next 4",
  ]);
  assert.deepEqual(edges("try {return result} finally {throw error}"), [
    "0 next 1",
    "1 cleanup 2",
    "2 next 3",
  ]);
  assert.deepEqual(
    edges("try {if(ok) return value; log()} finally {release()}"),
    [
      "0 next 1",
      "1 yes 2",
      "1 no 3",
      "2 cleanup 4",
      "3 always 4",
      "4 next 5",
      "5 next 6",
      "6 normal 7",
    ],
  );
  assert.deepEqual(
    edges("try {return x} catch(e){ignored()} finally {release()}"),
    [
      "0 next 1",
      "1 cleanup 4",
      "2 next 3",
      "3 always 4",
      "4 next 5",
      "5 next 6",
    ],
  );
});

test("empty top-level blocks, awaited references and exhaustive overrides have the correct exit", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  const read = (code: string) => {
    writeFileSync(join(f.workspace, "run.js"), code);
    return snapshot(new ApprovedFiles(f.workspace), "s", basis, ["run.js"]);
  };
  const empty = read("try{}finally{clean()}after()");
  assert.deepEqual(flowLinks(empty.actions).at(-1), {
    start: 2,
    label: "normal",
    end: 3,
  });
  assert(!sequenceLayout(empty.actions).messages[2].reply);
  for (const pending of ["p", "task.promise"]) {
    const { actions } = read(
      `async function f(){try{return await ${pending}}catch{recover()}finally{clean()}after()}`,
    );
    assert.equal(actions[1].kind, "await");
    assert.equal(actions[1].to, pending);
    assert.equal(actions[actions[1].trap!].kind, "catch");
    assert.equal(flowLinks(actions).at(-1)?.label, "normal");
  }
  const both = read(
    "function f(){try{return 1}finally{if(x)return 2;else throw e}}",
  );
  assert(!both.actions.some((a) => a.kind === "resume"));
  const inline = read("try{a();function f(){}}finally{b()}");
  assert.deepEqual(inline.gaps, ["source_partial"]);
  assert.deepEqual(
    inline.actions.map((a) => a.kind),
    ["call", "finally", "call", "resume"],
  );
  const crossed = read("try{a()}finally{}try{b()}catch(e){}");
  crossed.actions[0].trap = crossed.actions.findIndex(
    (a) => a.kind === "catch",
  );
  assert(!isImplementation(crossed));
});

test("unrepresentable control transfers leave an explicit gap without fabricating a straight path or dropping siblings", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  writeFileSync(join(f.workspace, "other.js"), "keep();");
  for (const body of [
    "try{try{run()}finally{inner()}}catch(e){recover()}",
    "try {run()} finally {try {end()} catch(e){log()}}",
    "while(ok){try{break}finally{clean()}}",
    "while(ok){try{run()}finally{continue}}",
  ]) {
    writeFileSync(join(f.workspace, "partial.js"), body);
    const report = snapshot(new ApprovedFiles(f.workspace), "s", basis, [
      "partial.js",
      "other.js",
    ]);
    assert.deepEqual(report.gaps, ["source_partial"]);
    assert.deepEqual(
      report.actions.map((a) => a.to),
      ["keep"],
    );
    assert.equal(report.files.length, 2);
  }
});
