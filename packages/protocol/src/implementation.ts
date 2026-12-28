import { nativeKey } from "./observation.js";
import { isInspectRequest, type InspectRequest } from "./inspection.js";
import { cleanupFallsThrough } from "./diagram-layout.js";
import { isSourceDiffRequest, type SourceDiffRequest } from "./source-diff.js";
import { record, planId, digestText, scopedPath, shortText } from "./plan.js";
export const behaviors = [
  "entry",
  "call",
  "await",
  "condition",
  "otherwise",
  "return",
  "throw",
  "catch",
  "finally",
  "resume",
] as const;
export type Behavior = {
  kind: (typeof behaviors)[number];
  from: string;
  to: string;
  line: number;
  file: number;
  depth: number;
  trap?: number;
  shortcut?: {
    when: "yes" | "no";
    mode: "evaluate" | "result";
    offset: number;
  };
};
export const diagramGaps = [
  "source_missing",
  "source_limit",
  "source_invalid",
  "source_stale",
  "source_empty",
  "source_partial",
  "evidence_incomplete",
] as const;
export type Gap = (typeof diagramGaps)[number];
export type TestReceipt = { seq: number; path: string; exitCode: number };
export type Implementation = {
  version: 1;
  id: string;
  sessionId: string;
  basis: string;
  source: "workflow" | "native";
  createdAt: string;
  files: {
    path: string;
    digest: string;
    directoryDigest?: string;
    step: string | null;
    evidence: number | null;
  }[];
  actions: Behavior[];
  gaps: Gap[];
  status: "completed" | "failed" | "cancelled" | "interrupted";
  retries: number;
  changes: number;
  tests: "unknown" | TestReceipt[];
};
export type Opinion = {
  id: string;
  node: number;
  decision: "accepted" | "missing";
};
export type NativeReportRange = { start: number; end: number };
export type DiagramSnapshot = Pick<
  Implementation,
  "id" | "basis" | "createdAt"
>;
export function isDiagramSnapshot(v: unknown): v is DiagramSnapshot {
  return (
    record(v) &&
    Object.keys(v).length === 3 &&
    planId(v.id) &&
    nativeKey(v.basis) &&
    v.basis !== "latest" &&
    shortText(v.createdAt, 40) &&
    Number.isFinite(Date.parse(v.createdAt))
  );
}
export function isNativeReportRange(v: unknown): v is NativeReportRange {
  return (
    record(v) &&
    Object.keys(v).length === 2 &&
    Number.isSafeInteger(v.start) &&
    Number.isSafeInteger(v.end) &&
    Number(v.start) > 0 &&
    Number(v.end) > Number(v.start)
  );
}
export type DiagramCommand =
  | InspectRequest
  | SourceDiffRequest
  | {
      type: "diagram.generate";
      sessionId: string;
      basis: string;
      nativeRange?: NativeReportRange;
      files: string[];
    }
  | ({ type: "diagram.review"; sessionId: string } & Opinion)
  | { type: "diagram.source"; sessionId: string; id: string; node: number }
  | {
      type: "diagram.export";
      sessionId: string;
      id: string;
      format: "svg" | "mmd";
      view: "sequence" | "flow";
    };
const bounded = (x: unknown, max: number) =>
  Number.isSafeInteger(x) && Number(x) >= 0 && Number(x) <= max;
export const sourceName = (v: unknown): v is string =>
  scopedPath(v) && !v.includes("/") && /\.[cm]?[jt]sx?$/i.test(v);
// Manual static analysis only. Execution artifacts and test receipts remain flat.
export function diagramSourceName(value: unknown): value is string {
  if (!scopedPath(value)) return false;
  const parts = value.split("/");
  const file = parts.pop();
  return (
    sourceName(file) &&
    parts.length <= 16 &&
    parts.every((part) => part.toLowerCase() !== "node_modules")
  );
}
const symbol = (s: unknown) =>
  typeof s === "string" && /^[a-zA-Z_$][\w$.]{0,79}$/.test(s);
export const testName = (path: unknown): path is string =>
  sourceName(path) && /^[\w.-]+\.test\.[cm]?js$/.test(path);
function testReceipts(value: unknown) {
  return (
    value === "unknown" ||
    (Array.isArray(value) &&
      value.length > 0 &&
      value.length <= 32 &&
      value.every(
        (entry: unknown, i) =>
          record(entry) &&
          Object.keys(entry).length === 3 &&
          testName(entry.path) &&
          bounded(entry.seq, Number.MAX_SAFE_INTEGER) &&
          Number(entry.seq) > (i ? value[i - 1].seq : 0) &&
          bounded(entry.exitCode, 2147483647),
      ))
  );
}
function validShortcut(
  actions: unknown[],
  i: number,
  row: Record<string, unknown>,
) {
  const jump = row.shortcut;
  if (jump === undefined) return true;
  if (
    row.kind !== "condition" ||
    row.trap !== undefined ||
    !record(jump) ||
    Object.keys(jump).length !== 3 ||
    (jump.when !== "yes" && jump.when !== "no") ||
    (jump.mode !== "evaluate" && jump.mode !== "result") ||
    typeof jump.offset !== "number" ||
    !bounded(jump.offset, actions.length - i - 1) ||
    jump.offset < (jump.mode === "result" ? 1 : 2)
  )
    return false;
  const end = i + jump.offset;
  let previous: unknown;
  for (let j = i + 1; j <= end; j++) {
    const a = actions[j];
    if (
      !record(a) ||
      a.file !== row.file ||
      a.from !== row.from ||
      a.depth !== row.depth ||
      (a.kind !== "condition" && a.kind !== "call" && a.kind !== "await")
    )
      return false;
    if (j === end)
      return jump.mode === "result"
        ? a.kind === "condition" && a.shortcut === undefined
        : record(previous) && previous.when !== jump.when;
    previous = a.kind === "condition" ? a.shortcut : undefined;
    if (a.kind === "condition" && previous === undefined) return false;
  }
  return false;
}

function validTrap(actions: unknown[], i: number, a: Record<string, unknown>) {
  const end = a.trap;
  if (end === undefined) return true;
  if (typeof end !== "number" || !bounded(end, actions.length - 1) || end <= i)
    return false;
  const target = actions[end];
  if (!record(target) || target.file !== a.file || target.from !== a.from)
    return false;
  const failure = a.kind === "call" || a.kind === "await" || a.kind === "throw";
  if (target.kind === "catch")
    return (
      failure &&
      !actions
        .slice(i + 1, end)
        .some(
          (row) =>
            record(row) && (row.kind === "finally" || row.kind === "resume"),
        )
    );
  const depth = target.depth;
  return (
    target.kind === "finally" &&
    typeof depth === "number" &&
    (failure || a.kind === "return") &&
    typeof a.depth === "number" &&
    depth <= a.depth &&
    actions
      .slice(i + 1, end)
      .every(
        (row) =>
          record(row) &&
          row.file === a.file &&
          row.from === a.from &&
          row.kind !== "entry" &&
          (!failure || row.kind !== "catch") &&
          row.kind !== "finally" &&
          row.kind !== "resume" &&
          typeof row.depth === "number" &&
          row.depth >= depth,
      )
  );
}

// Called only after every row has passed the shape and index checks.
function validCleanup(actions: Behavior[]) {
  for (let i = 0; i < actions.length; i++) {
    const opening = actions[i];
    if (opening.kind === "resume") return false;
    if (opening.kind !== "finally") continue;
    if (opening.to !== "unknown") return false;
    const start = i;
    while (actions[i + 1]?.depth > opening.depth) {
      const row = actions[++i];
      if (
        ["entry", "catch", "finally", "resume"].includes(row.kind) ||
        row.file !== opening.file ||
        row.from !== opening.from ||
        row.trap !== undefined
      )
        return false;
    }
    if (!cleanupFallsThrough(actions.slice(start, i + 1))) continue;
    const end = actions[++i];
    if (
      end?.kind !== "resume" ||
      end.to !== "unknown" ||
      end.depth !== opening.depth ||
      end.file !== opening.file ||
      end.from !== opening.from ||
      end.line < opening.line
    )
      return false;
  }
  return true;
}
export function isImplementation(v: unknown): v is Implementation {
  if (
    !record(v) ||
    Object.keys(v).length !== 13 ||
    v.version !== 1 ||
    !planId(v.id) ||
    !planId(v.sessionId) ||
    !shortText(v.basis, 128) ||
    !["workflow", "native"].some((x) => x === v.source) ||
    !shortText(v.createdAt, 40) ||
    !Number.isFinite(Date.parse(v.createdAt)) ||
    !Array.isArray(v.files) ||
    v.files.length > 12 ||
    !Array.isArray(v.actions) ||
    v.actions.length > 180 ||
    !Array.isArray(v.gaps) ||
    v.gaps.length > 16 ||
    !v.gaps.every((g) => diagramGaps.some((d) => d === g)) ||
    !["completed", "failed", "cancelled", "interrupted"].some(
      (x) => x === v.status,
    ) ||
    !bounded(v.retries, 4096) ||
    !bounded(v.changes, 4096) ||
    !testReceipts(v.tests) ||
    (v.source !== "native" && v.tests !== "unknown")
  )
    return false;
  const files = v.files,
    actions = v.actions;
  return (
    files.every(
      (f) =>
        record(f) &&
        diagramSourceName(f.path) &&
        (f.path.includes("/")
          ? Object.keys(f).length === 5 &&
            digestText(f.directoryDigest) &&
            f.step === null &&
            (v.source === "native" || f.evidence === null)
          : Object.keys(f).length === 4 && !("directoryDigest" in f)) &&
        digestText(f.digest) &&
        (f.step === null || planId(f.step)) &&
        (f.evidence === null || bounded(f.evidence, Number.MAX_SAFE_INTEGER)),
    ) &&
    new Set(files.map((f) => f.path)).size === files.length &&
    actions.every(
      (a, i) =>
        record(a) &&
        Object.keys(a).length ===
          6 + Number(a.trap !== undefined) + Number(a.shortcut !== undefined) &&
        validShortcut(actions, i, a) &&
        validTrap(actions, i, a) &&
        behaviors.some((k) => k === a.kind) &&
        symbol(a.from) &&
        symbol(a.to) &&
        bounded(a.line, 32769) &&
        a.line !== 0 &&
        bounded(a.file, files.length - 1) &&
        bounded(a.depth, 32),
    ) &&
    validCleanup(actions)
  );
}
export function isOpinion(v: unknown): v is Opinion {
  return (
    record(v) &&
    Object.keys(v).length === 3 &&
    planId(v.id) &&
    bounded(v.node, 179) &&
    (v.decision === "accepted" || v.decision === "missing")
  );
}
export function isDiagramCommand(v: unknown): v is DiagramCommand {
  if (!record(v) || !planId(v.sessionId)) return false;
  if (v.type === "workflow.inspect") return isInspectRequest(v);
  if (v.type === "diagram.diff") return isSourceDiffRequest(v);
  const n = Object.keys(v).length;
  if (v.type === "diagram.generate")
    return (
      (n === 4
        ? !("nativeRange" in v)
        : n === 5 &&
          nativeKey(v.basis) &&
          v.basis !== "latest" &&
          isNativeReportRange(v.nativeRange)) &&
      shortText(v.basis, 128) &&
      Array.isArray(v.files) &&
      v.files.length <= 12 &&
      v.files.every(diagramSourceName) &&
      new Set(v.files).size === v.files.length
    );
  if (!planId(v.id)) return false;
  if (v.type === "diagram.export")
    return (
      n === 5 &&
      (v.format === "svg" || v.format === "mmd") &&
      (v.view === "flow" || v.view === "sequence")
    );
  if (v.type === "diagram.source") return n === 4 && bounded(v.node, 179);
  return (
    v.type === "diagram.review" &&
    n === 5 &&
    isOpinion({ id: v.id, node: v.node, decision: v.decision })
  );
}
