import { record, planId, digestText, scopedPath, shortText } from "./plan.js";
export type WorkflowAssessment = {
  runId: string;
  revisionId: string;
  hash: string;
  model: string;
  result: "evidence_only" | "needs_review" | "unavailable";
  summary: string | null;
};
export function isWorkflowAssessment(x: unknown): x is WorkflowAssessment {
  return (
    record(x) &&
    Object.keys(x).length === 6 &&
    planId(x.runId) &&
    planId(x.revisionId) &&
    digestText(x.hash) &&
    shortText(x.model, 160) &&
    (x.result === "unavailable"
      ? x.summary === null
      : (x.result === "evidence_only" || x.result === "needs_review") &&
        shortText(x.summary, 1024))
  );
}
export const differenceFields = [
  "added",
  "removed",
  "model",
  "status",
  "retries",
  "dependencies",
  "artifacts",
  "description",
] as const;
export type WorkflowDifference = {
  previousRunId: string;
  steps: { stepId: string; fields: (typeof differenceFields)[number][] }[];
};
function isDifference(x: unknown): x is WorkflowDifference {
  return (
    record(x) &&
    Object.keys(x).length === 2 &&
    planId(x.previousRunId) &&
    Array.isArray(x.steps) &&
    x.steps.length <= 64 &&
    x.steps.every(
      (s) =>
        record(s) &&
        Object.keys(s).length === 2 &&
        planId(s.stepId) &&
        Array.isArray(s.fields) &&
        s.fields.length > 0 &&
        s.fields.length <= differenceFields.length &&
        s.fields.every((f) => differenceFields.some((d) => d === f)),
    )
  );
}
export type WorkflowIssue = {
  runId: string;
  revisionId: string;
  hash: string;
  code: "legacy_plan" | "graph_inconsistent";
};
export function isWorkflowIssue(x: unknown): x is WorkflowIssue {
  return (
    record(x) &&
    Object.keys(x).length === 4 &&
    planId(x.runId) &&
    planId(x.revisionId) &&
    digestText(x.hash) &&
    (x.code === "legacy_plan" || x.code === "graph_inconsistent")
  );
}
export const nodeStates = [
  "succeeded",
  "failed",
  "cancelled",
  "interrupted",
  "skipped",
] as const;
export type WorkflowNode = {
  stepId: string;
  title: string;
  description: string;
  dependsOn: string[];
  model: string;
  harness: string;
  state: (typeof nodeStates)[number];
  ms: number;
  retries: number[];
  evidence: number;
  error: string | null;
};
export type WorkflowArtifact = {
  file: string;
  sha256: string;
  stepId: string;
  action: "created" | "verified" | "unconfirmed";
  index: number;
};
export type WorkflowGraph = {
  runId: string;
  revisionId: string;
  hash: string;
  status: "completed" | "failed" | "cancelled" | "interrupted";
  nodes: WorkflowNode[];
  artifacts: WorkflowArtifact[];
  generatedAt: string;
  comparison?: WorkflowDifference;
  changes: string[];
  commands: never[];
  tests: never[];
};
const count = (x: unknown) => Number.isSafeInteger(x) && Number(x) >= 0;
export function isWorkflowGraph(x: unknown): x is WorkflowGraph {
  if (
    !record(x) ||
    Object.keys(x).length !== (x.comparison === undefined ? 10 : 11) ||
    (x.comparison !== undefined && !isDifference(x.comparison)) ||
    !planId(x.runId) ||
    !planId(x.revisionId) ||
    !digestText(x.hash) ||
    !["completed", "failed", "cancelled", "interrupted"].some(
      (s) => s === x.status,
    ) ||
    !shortText(x.generatedAt, 40) ||
    !Number.isFinite(Date.parse(x.generatedAt)) ||
    !Array.isArray(x.nodes) ||
    !x.nodes.length ||
    x.nodes.length > 32 ||
    !Array.isArray(x.artifacts) ||
    x.artifacts.length > 128 ||
    !Array.isArray(x.changes) ||
    x.changes.length > 66 ||
    !x.changes.every((a) => shortText(a, 128)) ||
    !Array.isArray(x.commands) ||
    x.commands.length ||
    !Array.isArray(x.tests) ||
    x.tests.length
  )
    return false;
  const ids = new Set<string>();
  for (const n of x.nodes) {
    if (
      !record(n) ||
      Object.keys(n).length !== 11 ||
      !planId(n.stepId) ||
      ids.has(n.stepId) ||
      !shortText(n.title, 160) ||
      !shortText(n.description) ||
      !Array.isArray(n.dependsOn) ||
      n.dependsOn.length > 32 ||
      !n.dependsOn.every((d) => ids.has(d)) ||
      !shortText(n.model, 128) ||
      !planId(n.harness) ||
      !nodeStates.some((s) => s === n.state) ||
      !count(n.ms) ||
      !count(n.evidence) ||
      !Array.isArray(n.retries) ||
      n.retries.length > 3 ||
      !n.retries.every(count) ||
      (n.error !== null && !planId(n.error))
    )
      return false;
    ids.add(n.stepId);
  }
  return x.artifacts.every(
    (a) =>
      record(a) &&
      Object.keys(a).length === 5 &&
      planId(a.stepId) &&
      ids.has(a.stepId) &&
      scopedPath(a.file) &&
      digestText(a.sha256) &&
      ["created", "verified", "unconfirmed"].some((k) => k === a.action) &&
      count(a.index),
  );
}

type WorkflowSnapshot = Pick<WorkflowGraph, "nodes" | "artifacts">;
function files(g: WorkflowSnapshot, id: string) {
  return g.artifacts
    .filter((a) => a.stepId === id)
    .map((a) => JSON.stringify([a.action, a.file, a.sha256]))
    .sort();
}
function* changedSteps(
  previous: WorkflowGraph,
  current: WorkflowSnapshot,
): Generator<WorkflowDifference["steps"][number]> {
  const ids = new Set(
    [...previous.nodes, ...current.nodes].map((n) => n.stepId),
  );
  for (const stepId of ids) {
    const a = previous.nodes.find((n) => n.stepId === stepId),
      b = current.nodes.find((n) => n.stepId === stepId);
    const fields: WorkflowDifference["steps"][number]["fields"] = [];
    if (!a || !b) fields.push(a ? "removed" : "added");
    else {
      if (a.harness !== b.harness || a.model !== b.model) fields.push("model");
      if (a.state !== b.state || a.error !== b.error) fields.push("status");
      if (a.title !== b.title || a.description !== b.description)
        fields.push("description");
      if (a.retries.length !== b.retries.length) fields.push("retries");
      if (
        JSON.stringify([...a.dependsOn].sort()) !==
        JSON.stringify([...b.dependsOn].sort())
      )
        fields.push("dependencies");
      if (
        JSON.stringify(files(previous, stepId)) !==
        JSON.stringify(files(current, stepId))
      )
        fields.push("artifacts");
    }
    if (fields.length) yield { stepId, fields };
  }
}

export function compareRuns(
  previous: WorkflowGraph,
  current: WorkflowSnapshot,
): WorkflowDifference {
  return {
    previousRunId: previous.runId,
    steps: [...changedSteps(previous, current)],
  };
}

// Only validate the recorded projection. Never supply a replacement to the UI.
export function matchesComparison(
  previous: WorkflowGraph,
  current: WorkflowGraph,
) {
  const saved = current.comparison;
  if (
    !saved ||
    previous.runId === current.runId ||
    saved.previousRunId !== previous.runId
  )
    return false;
  let index = 0;
  for (const expected of changedSteps(previous, current)) {
    const step = saved.steps[index++];
    if (
      !step ||
      step.stepId !== expected.stepId ||
      step.fields.length !== expected.fields.length ||
      step.fields.some((field, i) => field !== expected.fields[i])
    )
      return false;
  }
  return index === saved.steps.length;
}
