import { digestText, planId, record } from "./plan.js";

export type SourceDiffRequest = {
  type: "diagram.diff";
  sessionId: string;
  id: string;
  previous: string;
  node: number;
};
export type SourceChange = {
  kind: "add" | "remove";
  line: number;
  text: string;
  ending: "" | "\n" | "\r" | "\r\n" | "\u2028" | "\u2029";
};
export type SourceDiff = Pick<SourceDiffRequest, "id" | "previous" | "node"> & {
  before: string;
  after: string;
  changes: SourceChange[];
};
export const diffLimits = {
  lines: 1024,
  changes: 128,
  width: 512,
  bytes: 16 * 1024,
} as const;

function validPair(v: Record<string, unknown>) {
  return (
    planId(v.id) &&
    planId(v.previous) &&
    v.id !== v.previous &&
    Number.isSafeInteger(v.node) &&
    Number(v.node) >= 0 &&
    Number(v.node) < 180
  );
}
export function isSourceDiffRequest(v: unknown): v is SourceDiffRequest {
  return (
    record(v) &&
    v.type === "diagram.diff" &&
    Object.keys(v).length === 5 &&
    planId(v.sessionId) &&
    validPair(v)
  );
}
export function isSourceDiff(v: unknown): v is SourceDiff {
  if (
    !record(v) ||
    Object.keys(v).length !== 6 ||
    !validPair(v) ||
    !digestText(v.before) ||
    !digestText(v.after) ||
    !Array.isArray(v.changes) ||
    v.changes.length > diffLimits.changes ||
    (v.changes.length === 0) !== (v.before === v.after)
  )
    return false;
  const last = { add: 0, remove: 0 };
  const encoder = new TextEncoder();
  let bytes = 0;
  for (const row of v.changes) {
    if (
      !record(row) ||
      Object.keys(row).length !== 4 ||
      (row.kind !== "add" && row.kind !== "remove") ||
      typeof row.line !== "number" ||
      !Number.isSafeInteger(row.line) ||
      row.line <= last[row.kind] ||
      row.line > diffLimits.lines ||
      typeof row.text !== "string" ||
      row.text.length > diffLimits.width ||
      /[\0\n\r\u2028\u2029]/u.test(row.text) ||
      typeof row.ending !== "string" ||
      !["", "\r", "\n", "\r\n", "\u2028", "\u2029"].includes(row.ending)
    )
      return false;
    last[row.kind] = row.line;
    bytes += encoder.encode(row.text + row.ending).length;
  }
  return bytes <= diffLimits.bytes;
}
