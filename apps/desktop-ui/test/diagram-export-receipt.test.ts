import assert from "node:assert/strict";
import test from "node:test";
import type { Implementation } from "@corax/protocol";
import {
  diagramExportText,
  exportReceipt,
  sameSnapshot,
} from "../src/features/workbench/diagram-export-receipt.js";
import { translate } from "../src/i18n/index.js";

const command = {
  type: "diagram.export",
  sessionId: "s",
  id: "v1",
  format: "svg",
  view: "flow",
} as const;
const report: Implementation = {
  version: 1,
  sessionId: "s",
  id: "v1",
  createdAt: "2026-12-25T00:00:00Z",
  basis: "turn",
  source: "native",
  status: "completed",
  retries: 0,
  changes: 0,
  tests: "unknown",
  gaps: ["source_invalid"],
  files: [
    {
      path: "PrivateCanary.ts",
      digest: "a".repeat(64),
      step: null,
      evidence: null,
    },
  ],
  actions: (["entry", "condition", "return", "call", "catch"] as const).map(
    (kind, i) => ({
      kind,
      file: 0,
      line: i + 1,
      from: "privateCanary",
      to: i === 3 ? "secretName" : "privateCanary",
      depth: i === 2 ? 1 : 0,
      ...(i === 3 ? { trap: 4 } : {}),
    }),
  ),
};

test("export success requires the selected format and session; only scoped failures allow fallback", () => {
  const reportName = "report-00000000-0000-0000-0000-000000000000.svg";
  const success = { ok: true, sessionId: "s", reportName };
  const failed = {
    ok: false,
    sessionId: "s",
    error: { code: "report_failed", message: "secret" },
  };
  const saved = exportReceipt(command, report, success);
  assert.equal(saved.name, reportName);
  assert.equal(saved.status, "saved");
  const receipt = exportReceipt(command, report, failed);
  assert(receipt.fallback && !receipt.name);
  assert.equal(receipt.status, "failed");
  assert.doesNotMatch(JSON.stringify(receipt), /secret/);
  for (const result of [
    undefined,
    { ...success, sessionId: "other" },
    { ...success, reportName: undefined },
    { ...success, reportName: reportName.replace("svg", "mmd") },
    { ...failed, sessionId: "other" },
    { ...failed, sessionId: undefined },
    { ...failed, error: { code: "evidence_stale", message: "stale" } },
  ]) {
    const r = exportReceipt(command, report, result);
    assert(!r.name && !r.fallback);
    assert.equal(r.status, "unknown");
  }
  for (const patch of [
    { sessionId: "other" },
    { id: "v2" },
    { basis: "later" },
    { createdAt: "2026-12-26T00:00:00Z" },
  ])
    assert(!sameSnapshot(receipt, { ...report, ...patch }));
});

test("text alternatives retain branch, exception and reply direction without source names or paths", () => {
  const flow = diagramExportText(report, "flow", (k) => translate("zh-CN", k))!;
  assert.match(flow, /部分源码无法解析/);
  assert.match(flow, /#2 · 条件 · F1 L2 · 是 → #3 · 否 → #4/);
  assert.match(flow, /#4 · 调用 · F1 L4 · 异常 → #5/);
  const seq = diagramExportText(report, "sequence", (k) =>
    translate("en-US", k),
  )!;
  assert.match(seq, /#1 · Entry · F1 L1 · P0 ->> P1/);
  assert.match(seq, /#3 · Return · F1 L3 · P1 -->> P0/);
  assert.match(seq, /#4 · Call · F1 L4 · P1 ->> P2/);
  assert.doesNotMatch(flow + seq, /canary|secretName|\.ts|https?:|<script/i);
  const oversized = { ...report, actions: Array(181).fill(report.actions[0]) };
  assert.equal(
    diagramExportText(oversized, "flow", (k) => translate("en-US", k)),
    undefined,
  );
});
