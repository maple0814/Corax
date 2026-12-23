export type ExecutorInfo = {
  id: string;
  model: string;
  harness: string;
  provider: string;
  version: string;
};
export function isExecutorInfo(x: unknown): x is ExecutorInfo {
  return (
    record(x) &&
    Object.keys(x).length === 5 &&
    planId(x.id) &&
    shortText(x.model, 128) &&
    planId(x.harness) &&
    shortText(x.provider, 128) &&
    shortText(x.version, 128)
  );
}

export type Capability = "read" | "create";
export type PlanStep = {
  stepId: string;
  title: string;
  description: string;
  dependsOn: string[];
  executorProfileId: string;
  allowedCapabilities: Capability[];
  workspaceScope: string[];
  acceptanceCriteria: string[];
  timeout: number;
  retryPolicy: { maxRetries: number };
  expectedArtifacts: string[];
};
export type PlanDraft = { summary: string; risks: string[]; steps: PlanStep[] };
export type PlanRevision = {
  revisionId: string;
  parentId: string | null;
  sessionId: string;
  workspace: string;
  author: string;
  executors?: ExecutorInfo[];
  createdAt: string;
  draft: PlanDraft;
  changes: string[];
  hash: string;
};
export type ReviewDecision = "approved" | "rejected" | "revision_requested";
export type Review = {
  revisionId: string;
  sessionId: string;
  workspace: string;
  hash: string;
  decision: ReviewDecision;
  actor: "local_user";
  at: string;
  bindings: string;
};
export type PlanView = { revision: PlanRevision; review?: Review };
export function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
export function shortText(v: unknown, n = 4096): v is string {
  return (
    typeof v === "string" &&
    v.trim().length > 0 &&
    v.length <= n &&
    !v.includes("\0")
  );
}
function list(v: unknown, min = 0, n = 512, max = 32): v is string[] {
  return (
    Array.isArray(v) &&
    v.length >= min &&
    v.length <= max &&
    v.every((x) => shortText(x, n)) &&
    new Set(v).size === v.length
  );
}
export function planId(v: unknown): v is string {
  return typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(v);
}
export function scopedPath(v: unknown): v is string {
  return (
    shortText(v, 240) &&
    v
      .split("/")
      .every(
        (part) =>
          /^[\p{L}\p{N}_-][\p{L}\p{N}._ -]*$/u.test(part) &&
          !/[. ]$/.test(part) &&
          !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part),
      )
  );
}
export function isPlanStep(s: unknown): s is PlanStep {
  return (
    record(s) &&
    Object.keys(s).length === 11 &&
    planId(s.stepId) &&
    shortText(s.title, 160) &&
    shortText(s.description) &&
    list(s.dependsOn) &&
    s.dependsOn.every(planId) &&
    planId(s.executorProfileId) &&
    list(s.allowedCapabilities, 1) &&
    s.allowedCapabilities.every((x) => x === "read" || x === "create") &&
    list(s.workspaceScope) &&
    s.workspaceScope.every(scopedPath) &&
    list(s.acceptanceCriteria, 1) &&
    Number.isInteger(s.timeout) &&
    Number(s.timeout) >= 5 &&
    Number(s.timeout) <= 900 &&
    record(s.retryPolicy) &&
    Object.keys(s.retryPolicy).length === 1 &&
    Number.isInteger(s.retryPolicy.maxRetries) &&
    Number(s.retryPolicy.maxRetries) >= 0 &&
    Number(s.retryPolicy.maxRetries) <= 3 &&
    list(s.expectedArtifacts) &&
    s.expectedArtifacts.every(scopedPath)
  );
}
export function isPlanDraft(v: unknown): v is PlanDraft {
  return (
    record(v) &&
    Object.keys(v).length === 3 &&
    shortText(v.summary) &&
    list(v.risks) &&
    Array.isArray(v.steps) &&
    v.steps.length > 0 &&
    v.steps.length <= 32 &&
    v.steps.every(isPlanStep) &&
    new TextEncoder().encode(JSON.stringify(v)).length <= 65536
  );
}
export function isReviewDecision(v: unknown): v is ReviewDecision {
  return v === "approved" || v === "rejected" || v === "revision_requested";
}
export function digestText(v: unknown): v is string {
  return typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
}
function matchesExecutors(steps: PlanStep[], executors: ExecutorInfo[]) {
  const ids = new Set(steps.map((s) => s.executorProfileId));
  return ids.size === executors.length && executors.every((x) => ids.has(x.id));
}
export function isPlanView(v: unknown): v is PlanView {
  if (!record(v) || !record(v.revision)) return false;
  const r = v.revision,
    d = v.review;
  return (
    Object.keys(v).length === (d === undefined ? 1 : 2) &&
    Object.keys(r).length === (r.executors === undefined ? 9 : 10) &&
    (r.executors === undefined ||
      (Array.isArray(r.executors) &&
        r.executors.length <= 32 &&
        r.executors.every(isExecutorInfo) &&
        new Set(r.executors.map((x) => x.id)).size === r.executors.length)) &&
    planId(r.revisionId) &&
    (r.parentId === null || planId(r.parentId)) &&
    planId(r.sessionId) &&
    shortText(r.workspace) &&
    shortText(r.author, 160) &&
    shortText(r.createdAt, 40) &&
    Number.isFinite(Date.parse(r.createdAt)) &&
    isPlanDraft(r.draft) &&
    (r.executors === undefined ||
      matchesExecutors(r.draft.steps, r.executors)) &&
    list(r.changes, 0, 128, 66) &&
    digestText(r.hash) &&
    (d === undefined ||
      (record(d) &&
        Object.keys(d).length === 8 &&
        d.revisionId === r.revisionId &&
        d.sessionId === r.sessionId &&
        d.workspace === r.workspace &&
        d.hash === r.hash &&
        isReviewDecision(d.decision) &&
        d.actor === "local_user" &&
        shortText(d.at, 40) &&
        Number.isFinite(Date.parse(d.at)) &&
        digestText(d.bindings)))
  );
}
