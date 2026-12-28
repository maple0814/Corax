import { randomUUID } from "node:crypto";
import {
  isImplementation,
  sourceName,
  type Implementation,
  type Gap,
  type WorkflowGraph,
  type TestReceipt,
} from "@corax/protocol";
import { type ApprovedFiles, checksum } from "../workspace/approved-files.js";
import { readDiagramSource } from "../workspace/diagram-source.js";
import { analyzeSource } from "./source-analysis.js";
export type Basis = {
  id: string;
  status: Implementation["status"];
  graph?: WorkflowGraph;
  files: Map<string, number>;
  tests?: TestReceipt[];
  incomplete?: boolean;
};

export function snapshot(
  inputs: ApprovedFiles,
  sessionId: string,
  basis: Basis,
  selected: string[],
  captured?: Map<string, string>,
): Implementation {
  const { graph } = basis;
  const receipts =
    graph?.artifacts.filter((a) => a.action !== "unconfirmed") ?? [];
  const gaps = new Set<Gap>();
  const files: Implementation["files"] = [],
    actions: Implementation["actions"] = [];
  const allowed = [...new Set(receipts.map((a) => a.file))];
  const sourcePaths = allowed.filter(sourceName);
  const paths = selected.length ? selected : sourcePaths;
  const selectedPaths = new Set(paths);
  if (
    basis.incomplete ||
    graph?.artifacts.some((a) => a.action === "unconfirmed")
  )
    gaps.add("evidence_incomplete");
  if (
    (!selected.length && sourcePaths.length > paths.length) ||
    (selected.length && sourcePaths.some((path) => !selectedPaths.has(path)))
  )
    gaps.add("source_partial");
  if (paths.length > 12) gaps.add("source_limit");
  for (const path of paths.slice(0, 12)) {
    const receipt = receipts.find((r) => r.file === path);
    let source: ReturnType<typeof readDiagramSource>;
    try {
      source = readDiagramSource(inputs, path);
    } catch {
      gaps.add("source_missing");
      continue;
    }
    const { text, directoryDigest } = source;
    const digest = checksum(text);
    if (receipts.some((r) => r.file === path && r.sha256 !== digest)) {
      gaps.add("source_stale");
      continue;
    }
    captured?.set(path, text);
    const file =
      files.push({
        path,
        digest,
        ...(directoryDigest && { directoryDigest }),
        step: receipt?.stepId ?? null,
        evidence: receipt?.index ?? basis.files.get(path) ?? null,
      }) - 1;
    try {
      const rows = analyzeSource(text, file, path, () =>
        gaps.add("source_partial"),
      );
      if (rows.length + actions.length > 180) {
        gaps.add("source_limit");
        continue;
      }
      for (const row of rows)
        if (row.trap !== undefined) row.trap += actions.length;
      actions.push(...rows);
    } catch (error) {
      gaps.add(
        error instanceof Error && error.message === "source_limit"
          ? "source_limit"
          : "source_invalid",
      );
    }
  }
  if (!actions.length) gaps.add("source_empty");
  const report: Implementation = {
    version: 1,
    id: randomUUID(),
    sessionId,
    basis: basis.id,
    source: graph ? "workflow" : "native",
    createdAt: new Date().toISOString(),
    files,
    actions,
    gaps: [...gaps],
    status: basis.status,
    retries: graph?.nodes.reduce((n, x) => n + x.retries.length, 0) ?? 0,
    changes: graph
      ? receipts.filter((a) => a.action === "created").length
      : basis.files.size,
    tests: !graph && basis.tests?.length ? basis.tests : "unknown",
  };
  if (!isImplementation(report)) throw new Error("invalid_report");
  inputs.check();
  return report;
}
export function locate(
  inputs: ApprovedFiles,
  report: Implementation,
  node: number,
) {
  const row = report.actions[node],
    file = report.files[row.file];
  const { text, directoryDigest } = readDiagramSource(
    inputs,
    file.path,
    file.directoryDigest,
  );
  if (directoryDigest !== file.directoryDigest) throw new Error("source_stale");
  if (checksum(text) !== file.digest) throw new Error("source_stale");
  // Trap indices are global in the stored snapshot, local in a fresh parse.
  // Repeated calls on the same line must not validate each other's evidence.
  const local = report.actions.filter((a) => a.file === row.file);
  const actual = analyzeSource(text, row.file, file.path)[local.indexOf(row)];
  const valid =
    actual &&
    actual.line === row.line &&
    actual.from === row.from &&
    actual.to === row.to &&
    actual.kind === row.kind &&
    actual.depth === row.depth &&
    actual.shortcut?.when === row.shortcut?.when &&
    actual.shortcut?.mode === row.shortcut?.mode &&
    actual.shortcut?.offset === row.shortcut?.offset &&
    (actual.trap === undefined
      ? row.trap === undefined
      : row.trap !== undefined &&
        local[actual.trap] === report.actions[row.trap]);
  const line = text.split(/\r\n|[\n\r\u2028\u2029]/u)[row.line - 1];
  if (!valid || line === undefined) throw new Error("source_stale");
  inputs.check();
  return line.slice(0, 512);
}
