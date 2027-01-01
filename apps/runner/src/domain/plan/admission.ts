import { createHash, randomUUID } from "node:crypto";
import {
  isPlanDraft,
  isAutomaticAnalysis,
  isPlanView,
  type PlanView,
  type PlanRevision,
  type PlanStep,
  type ReviewDecision,
  type Review,
  type Capability,
} from "@corax/protocol";
export type Profile = {
  managed?: import("@corax/protocol").DispatchProfile;
  agentInstanceId?: string;
  ref?: string;
  id: string;
  model: string;
  harness: string;
  capabilities: readonly Capability[];
  concurrency: number;
  provider?: string;
  version?: string;
  workspacePolicy?: string;
  approvalPolicy?: string;
  rootIdentity?: string;
  worktree?: PlanRevision["worktree"];
};
export type Scope = {
  orchestration?: {
    policy: import("@corax/protocol").AgentPolicy;
    mainInstance: string;
  };
  sessionId: string;
  workspace: string;
  profiles: readonly Profile[];
};
export type CompiledPlan = { steps: PlanStep[]; bindings: string };
export function digest(value: unknown) {
  return createHash("sha256")
    .update(
      JSON.stringify(value, (_, x: unknown) =>
        x && typeof x === "object" && !Array.isArray(x)
          ? Object.fromEntries(
              Object.entries(x).sort(([a], [b]) =>
                a < b ? -1 : a > b ? 1 : 0,
              ),
            )
          : x,
      ),
    )
    .digest("hex");
}
export function compilePlan(
  input: unknown,
  profiles: readonly Profile[],
): CompiledPlan {
  if (!isPlanDraft(input)) throw new Error("invalid_plan");
  const { steps } = structuredClone(input);
  if (steps.reduce((n, s) => n + s.workspaceScope.length, 0) > 128)
    throw new Error("scope_limit");
  const ids = new Set(steps.map((s) => s.stepId));
  if (ids.size !== steps.length) throw new Error("duplicate_step");
  const targets = new Set<string>();
  const bindings = steps.map((s) => {
    if (s.dependsOn.some((id) => !ids.has(id)))
      throw new Error("unknown_dependency");
    const profile = profiles.find((p) => p.id === s.executorProfileId);
    if (
      !profile ||
      s.allowedCapabilities.some((cap) => !profile.capabilities.includes(cap))
    )
      throw new Error("unsupported_profile");
    if (
      s.allowedCapabilities.includes("create") !==
        Boolean(s.expectedArtifacts.length) ||
      s.expectedArtifacts.some((path) => !s.workspaceScope.includes(path)) ||
      (!s.allowedCapabilities.includes("read") &&
        s.workspaceScope.some((path) => !s.expectedArtifacts.includes(path)))
    )
      throw new Error("invalid_scope");
    if (
      profile.workspacePolicy === "exclusive-root" &&
      s.workspaceScope.some((file) => file.includes("/"))
    )
      throw new Error("invalid_scope");
    if (profile.harness === "checksum" && !s.workspaceScope.length)
      throw new Error("invalid_scope");
    for (const path of s.expectedArtifacts) {
      const key = path.normalize("NFC").toLowerCase();
      if (targets.has(key)) throw new Error("duplicate_target");
      targets.add(key);
    }
    return {
      profile,
      stepId: s.stepId,
      capabilities: s.allowedCapabilities,
      scope: s.workspaceScope,
    };
  });
  const pending = new Map(steps.map((s) => [s.stepId, s]));
  const sorted: PlanStep[] = [];
  while (pending.size) {
    const next = Array.from(pending.values()).find((s) =>
      s.dependsOn.every((id) => !pending.has(id)),
    );
    if (!next) throw new Error("dependency_cycle");
    pending.delete(next.stepId);
    sorted.push(next);
  }
  return { steps: sorted, bindings: digest(bindings) };
}
export function revise(
  input: unknown,
  scope: Scope,
  author: string,
  parent?: PlanRevision,
  plannerRef?: string,
): PlanRevision {
  if (!isPlanDraft(input)) throw new Error("invalid_plan");
  const { bindings } = compilePlan(input, scope.profiles);
  if (
    parent &&
    (parent.sessionId !== scope.sessionId ||
      parent.workspace !== scope.workspace)
  )
    throw new Error("plan_scope_mismatch");
  const changes: string[] = [];
  if (parent) {
    for (const s of parent.draft.steps)
      if (!input.steps.some((x) => x.stepId === s.stepId))
        changes.push("-" + s.stepId);
    if (parent.draft.summary !== input.summary) changes.push("~summary");
    if (digest(parent.draft.risks) !== digest(input.risks))
      changes.push("~risks");
  }
  for (const s of input.steps) {
    const old = parent?.draft.steps.find((x) => x.stepId === s.stepId);
    if (!old) changes.push("+" + s.stepId);
    else if (digest(old) !== digest(s)) changes.push("~" + s.stepId);
  }
  const worktree = scope.profiles.find((p) => p.worktree)?.worktree;
  const revision = {
    ...scope.orchestration,
    ...(worktree ? { worktree } : {}),
    revisionId: randomUUID(),
    parentId: parent?.revisionId ?? null,
    sessionId: scope.sessionId,
    workspace: scope.workspace,
    author,
    ...(plannerRef ? { plannerRef } : {}),
    executors: scope.profiles
      .filter((p) => input.steps.some((s) => s.executorProfileId === p.id))
      .map(({ id, provider, model, harness, version, ref, managed }) => ({
        ...(managed ? { managed: structuredClone(managed) } : {}),
        ...(ref ? { ref } : {}),
        id,
        provider: provider ?? harness,
        model,
        harness,
        version: version ?? "unknown",
      })),
    createdAt: new Date().toISOString(),
    draft: structuredClone(input),
    changes,
  };
  return { ...revision, hash: digest({ revision, bindings }) };
}
export function revisionExecutor(view: PlanView) {
  const profile = view.revision.executors?.find(
    (x) => x.harness !== "checksum" && x.id !== "main",
  );
  if (profile?.ref) return profile.ref;
  return profile?.harness === "api" ? "api:deepseek" : profile?.model;
}
export function verifyRevision(view: PlanView, scope: Scope) {
  if (
    !isPlanView(view) ||
    view.revision.workspace !== scope.workspace ||
    view.revision.sessionId !== scope.sessionId
  )
    throw new Error("plan_scope_mismatch");
  const { hash, ...revision } = view.revision;
  if (
    revision.mainInstance &&
    revision.mainInstance !== scope.orchestration?.mainInstance
  )
    throw new Error("plan_scope_mismatch");
  const compiled = compilePlan(revision.draft, scope.profiles);
  if (digest({ revision, bindings: compiled.bindings }) !== hash)
    throw new Error("plan_hash_mismatch");
  return compiled;
}
export function reviewPlan(
  view: PlanView,
  scope: Scope,
  revisionId: string,
  hash: string,
  decision: ReviewDecision,
  actor: Review["actor"] = "local_user",
): Review {
  const { bindings } = verifyRevision(view, scope);
  if (
    (actor === "policy_auto" &&
      (!isAutomaticAnalysis(view.revision) || decision !== "approved")) ||
    view.review ||
    view.revision.revisionId !== revisionId ||
    view.revision.hash !== hash
  )
    throw new Error("stale_review");
  return {
    sessionId: scope.sessionId,
    workspace: scope.workspace,
    revisionId,
    hash,
    decision,
    actor,
    at: new Date().toISOString(),
    bindings,
  };
}
export function admit(view: PlanView, scope: Scope): CompiledPlan {
  const compiled = verifyRevision(view, scope);
  if (
    view.review?.decision !== "approved" ||
    view.review.bindings !== compiled.bindings
  )
    throw new Error("plan_not_approved");
  return compiled;
}
