import { isDispatchProfile, type DispatchProfile } from "./managed.js";
import { isRemoteRef } from "./model-ref.js";
import { isAgentPolicy, type AgentPolicy } from "./policy.js";
export type ExecutorInfo = {
  managed?: DispatchProfile;
  ref?: string;
  id: string;
  model: string;
  harness: string;
  provider: string;
  version: string;
};
export function isExecutorInfo(x: unknown): x is ExecutorInfo {
  return (
    record(x) &&
    Object.keys(x).length ===
      (x.ref === undefined ? 5 : 6) + Number(x.managed !== undefined) &&
    (x.managed === undefined || isDispatchProfile(x.managed)) &&
    (x.ref === undefined || isRemoteRef(x.ref)) &&
    planId(x.id) &&
    shortText(x.model, 128) &&
    planId(x.harness) &&
    shortText(x.provider, 128) &&
    shortText(x.version, 128)
  );
}

export type Capability = "read" | "create";
// These limits are part of the persisted dispatch-input contract. Keep them
// in the shared protocol so admission, execution and replay use one boundary.
export const MAX_PLAN_INPUT_FILES = 32;
export const MAX_PLAN_INPUT_FILE_BYTES = 32 * 1024;
export const MAX_PLAN_INPUT_BYTES = 64 * 1024;
export const MAX_PLAN_ARTIFACT_FILES = 32;
export const MAX_PLAN_SCOPE_FILES =
  MAX_PLAN_INPUT_FILES + MAX_PLAN_ARTIFACT_FILES;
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
export type PlanWorktree = {
  version: 1;
  repository: string;
  identity: string;
  branch: string;
  head: string;
};
export function isPlanWorktree(v: unknown): v is PlanWorktree {
  return (
    record(v) &&
    Object.keys(v).length === 5 &&
    v.version === 1 &&
    digestText(v.repository) &&
    digestText(v.identity) &&
    shortText(v.branch, 256) &&
    !/[\p{Cc}\p{Cf}]/u.test(v.branch) &&
    typeof v.head === "string" &&
    /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(v.head)
  );
}
export type PlanRevision = {
  worktree?: PlanWorktree;
  policy?: AgentPolicy;
  mainInstance?: string;
  revisionId: string;
  parentId: string | null;
  sessionId: string;
  workspace: string;
  author: string;
  plannerRef?: string;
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
  actor: "local_user" | "policy_auto";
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
    list(s.workspaceScope, 0, 512, MAX_PLAN_SCOPE_FILES) &&
    s.workspaceScope.every(scopedPath) &&
    Array.isArray(s.expectedArtifacts) &&
    s.workspaceScope.filter(
      (file) => !(s.expectedArtifacts as unknown[]).includes(file),
    ).length <= MAX_PLAN_INPUT_FILES &&
    list(s.acceptanceCriteria, 1) &&
    Number.isInteger(s.timeout) &&
    Number(s.timeout) >= 5 &&
    Number(s.timeout) <= 900 &&
    record(s.retryPolicy) &&
    Object.keys(s.retryPolicy).length === 1 &&
    Number.isInteger(s.retryPolicy.maxRetries) &&
    Number(s.retryPolicy.maxRetries) >= 0 &&
    Number(s.retryPolicy.maxRetries) <= 3 &&
    list(s.expectedArtifacts, 0, 512, MAX_PLAN_ARTIFACT_FILES) &&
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
    Object.keys(r).length ===
      (r.executors === undefined ? 9 : 10) +
        (r.worktree === undefined ? 0 : 1) +
        (r.plannerRef === undefined ? 0 : 1) +
        (r.policy === undefined ? 0 : 2) &&
    (r.worktree === undefined || isPlanWorktree(r.worktree)) &&
    (r.policy === undefined
      ? r.mainInstance === undefined
      : isAgentPolicy(r.policy) &&
        shortText(r.mainInstance, 256) &&
        (!r.policy.reporter ||
          (r.plannerRef === undefined &&
            r.mainInstance.startsWith(`${r.policy.reporter.instanceId}:`)))) &&
    (r.plannerRef === undefined || isRemoteRef(r.plannerRef)) &&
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
        (d.actor === "local_user" ||
          (d.actor === "policy_auto" &&
            d.decision === "approved" &&
            isAutomaticAnalysis(r as PlanRevision))) &&
        shortText(d.at, 40) &&
        Number.isFinite(Date.parse(d.at)) &&
        digestText(d.bindings)))
  );
}

export function isAutomaticAnalysis(r: PlanRevision) {
  return (
    r.policy?.mode === "auto" &&
    !r.policy.reporter &&
    r.mainInstance?.startsWith("codex:") === true &&
    !r.plannerRef &&
    r.executors?.length === 1 &&
    r.executors[0].id === "codex" &&
    r.executors[0].harness === "codex" &&
    r.executors[0].version === "0.177.4" &&
    r.draft.steps.length <= r.policy.parallel &&
    r.draft.steps.every(
      (s) =>
        s.executorProfileId === "codex" &&
        s.workspaceScope.length === 0 &&
        s.expectedArtifacts.length === 0 &&
        s.allowedCapabilities.length === 1 &&
        s.allowedCapabilities[0] === "read" &&
        s.retryPolicy.maxRetries === 0,
    )
  );
}
