import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { diagramLayout, type Implementation } from "@corax/protocol";
import { analyzeSource } from "../src/orchestration/source-analysis.js";
import { renderDiagram } from "../src/orchestration/diagram-export.js";
import {
  snapshot,
  locate,
  type Basis,
} from "../src/orchestration/implementation.js";
import { ApprovedFiles } from "../src/workspace/approved-files.js";
import { verifyStaticSvg } from "./fixtures/diagram-reopen.js";
import { svgConnections } from "./fixtures/svg-connections.js";

function report(...sources: string[]): Implementation {
  const files = sources.map((_, i) => ({
    path: `part${i}.ts`,
    digest: "1".repeat(64),
    step: null,
    evidence: null,
  }));
  return {
    version: 1,
    id: "report",
    sessionId: "session",
    basis: "turn",
    source: "native",
    createdAt: "2026-01-01T00:00:00Z",
    files,
    gaps: [],
    actions: sources.flatMap((code, i) =>
      analyzeSource(code, i, files[i].path),
    ),
    status: "completed",
    retries: 0,
    changes: 0,
    tests: "unknown",
  };
}

test("caller as a function and same-named symbols in separate files do not alias the outside caller", () => {
  const source = "function caller() { check(); return true; }";
  const r = report(source, source);
  const expected = [
    "P0->>P1",
    "P1->>P2",
    "P1-->>P0",
    "P0->>P3",
    "P3->>P4",
    "P3-->>P0",
  ];
  const svg = renderDiagram(r, "sequence", "svg");
  assert.deepEqual(svgConnections(svg, "sequence"), expected);
  assert.deepEqual(
    renderDiagram(r, "sequence", "mmd")
      .split("\n")
      .filter((l) => l.includes(":"))
      .map((l) => l.split(":")[0]),
    expected,
  );
  assert.equal(diagramLayout(r.actions, "sequence").lanes.length, 5);
  assert.doesNotMatch(svg, /caller|check|part0/);
});

test("empty branches rejoin the same step with distinct arrows and readable outcomes", () => {
  const r = report("if (ok) {} finish();");
  const expected = ["N0 -->|yes| N1", "N0 -->|no| N1"];
  assert.deepEqual(
    renderDiagram(r, "flow", "mmd").split("\n").slice(-2),
    expected,
  );
  const svg = renderDiagram(r, "flow", "svg");
  assert.deepEqual(svgConnections(svg, "flow"), expected);
  const { links } = diagramLayout(r.actions, "flow");
  assert.notEqual(links[0].path, links[1].path);
  const labels = Array.from(
    svg.matchAll(/<text x="(\d+)" y="(\d+)">(yes|no)<\/text>/g),
    ([, x, y]) => ({ x: Number(x), y: Number(y) }),
  );
  assert.equal(labels.length, 2);
  assert(
    Math.abs(labels[0].x - labels[1].x) >= 24 ||
      Math.abs(labels[0].y - labels[1].y) >= 16,
  );
});

test("deep conditional bypasses stay outside every box and inside the exported canvas", () => {
  for (const depth of [8, 16, 31]) {
    const r = report(
      `function f(){${"if(ok){".repeat(depth)}return 1;${"}".repeat(depth)}return 0;}`,
    );
    const routes = svgConnections(renderDiagram(r, "flow", "svg"), "flow");
    assert.equal(routes.length, 1 + 2 * depth);
    for (let i = 1; i <= depth; i++)
      assert(routes.includes(`N${i} -->|no| N${depth + 2}`));
  }
});

test("the offline check detects reversed messages, missing arrows and a solid exception edge with unchanged labels", () => {
  const r = report("function f(){ try { next(); } catch (e) { retry(); } }");
  const svg = renderDiagram(r, "sequence", "svg");
  const reversed = svg.replace(
    /d="M(\d+) (\d+)H(\d+)" marker-end/,
    'd="M$3 $2H$1" marker-end',
  );
  assert.equal(svgConnections(svg, "sequence")[0], "P0->>P1");
  assert.equal(svgConnections(reversed, "sequence")[0], "P1->>P0");
  assert.throws(
    () => svgConnections(svg.replace('marker-end="url(#tip)"', ""), "sequence"),
    /missing_arrow/,
  );
  const flow = renderDiagram(r, "flow", "svg");
  assert.throws(
    () => svgConnections(flow.replace('stroke-dasharray="5 3"', ""), "flow"),
    /wrong_error_style/,
  );
});

test("all export modes redact file paths and source symbols and reject unsafe structure", () => {
  const r = report(
    "export function privateCredentialCanary(){ return bearerTokenCanary; }",
  );
  r.files[0].path = "AbsolutePathCanary.ts";
  for (const view of ["sequence", "flow"] as const)
    for (const format of ["svg", "mmd"] as const) {
      const rendered = renderDiagram(r, view, format);
      assert.match(rendered, /F1 L/);
      assert.doesNotMatch(
        rendered,
        /privateCredentialCanary|bearerTokenCanary|AbsolutePathCanary/,
      );
      if (format === "svg") verifyStaticSvg(rendered);
      else
        assert.doesNotMatch(rendered, /https?:|file:|<script|href|on\w+\s*=/i);
    }

  const absolute = structuredClone(r);
  absolute.files[0].path = "/Users/fixture/PRIVATE_PATH_CANARY.ts";
  assert.throws(() => renderDiagram(absolute, "flow", "svg"), /invalid_report/);

  const unsafe = structuredClone(r);
  unsafe.actions[0].to = "<script";
  assert.throws(
    () => renderDiagram(unsafe, "sequence", "mmd"),
    /invalid_report/,
  );

  const oversized = structuredClone(r);
  oversized.actions = Array(181).fill(r.actions[0]);
  assert.throws(
    () => renderDiagram(oversized, "flow", "mmd"),
    /invalid_report/,
  );
});

test("partial source failures keep verified nodes and source locations", () => {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-diagram-failures-")),
  );
  try {
    writeFileSync(join(root, "broken.ts"), "function broken( {");
    writeFileSync(join(root, "good.ts"), "function good(){ return true; }");
    writeFileSync(join(root, "large.ts"), "x();".repeat(181));
    const inputs = new ApprovedFiles(root);
    const basis: Basis = {
      id: "basis",
      status: "completed",
      files: new Map(),
    };
    const report = snapshot(inputs, "session", basis, [
      "broken.ts",
      "good.ts",
      "large.ts",
    ]);

    assert(report.gaps.includes("source_invalid"));
    assert(report.gaps.includes("source_limit"));
    assert(report.actions.length > 0);
    assert.equal(
      report.files.map((file) => file.path).join(","),
      "broken.ts,good.ts,large.ts",
    );
    assert.match(locate(inputs, report, 0), /return true/);

    for (const view of ["sequence", "flow"] as const)
      for (const format of ["svg", "mmd"] as const) {
        const rendered = renderDiagram(report, view, format);
        assert.doesNotMatch(rendered, /broken\.ts|large\.ts|function|true/);
        if (format === "svg") verifyStaticSvg(rendered);
      }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
