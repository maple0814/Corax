import {
  record,
  planId,
  digestText,
  type PlanRevision,
  type ExecutorInfo,
} from "./plan.js";
export type Adjustment = {
  type: "plan.adjust";
  sessionId: string;
  revisionId: string;
  hash: string;
  stepId: string;
  executor: string;
  dependsOn: string[];
  restore?: string;
};
export function isAdjustment(v: unknown): v is Adjustment {
  return (
    record(v) &&
    Object.keys(v).length === (v.restore === undefined ? 7 : 8) &&
    (v.restore === undefined ||
      (digestText(v.restore) &&
        v.executor !== "main" &&
        v.executor !== "checksum")) &&
    v.type === "plan.adjust" &&
    planId(v.sessionId) &&
    planId(v.revisionId) &&
    digestText(v.hash) &&
    planId(v.stepId) &&
    planId(v.executor) &&
    Array.isArray(v.dependsOn) &&
    v.dependsOn.length <= 31 &&
    v.dependsOn.every(planId) &&
    !v.dependsOn.includes(v.stepId) &&
    new Set(v.dependsOn).size === v.dependsOn.length
  );
}

export const planWindow = 16;
export type ExecutorReturn = {
  source: PlanRevision;
  profile: ExecutorInfo;
  stepId: string;
  targetHash: string;
  distance: number;
};

export function adjustmentItem(stepId: string) {
  return `adjust:${stepId}`;
}

// Only an explicit edit can carry a previous choice forward. A new planner
// turn can share the same parent, author and step IDs, but never this marker.
export function nextExecutorReturn(
  parent: PlanRevision | undefined,
  revision: PlanRevision,
  event: { turnId?: string; itemId?: string },
  previous?: ExecutorReturn,
): ExecutorReturn | undefined {
  const id = revision.changes[0]?.slice(1);
  if (
    !parent ||
    !revision.policy ||
    !revision.executors ||
    event.turnId !== undefined ||
    !planId(id) ||
    event.itemId !== adjustmentItem(id) ||
    revision.changes.length !== 1 ||
    revision.changes[0] !== `~${id}` ||
    revision.parentId !== parent.revisionId ||
    revision.revisionId === parent.revisionId ||
    revision.sessionId !== parent.sessionId ||
    revision.workspace !== parent.workspace ||
    revision.mainInstance !== parent.mainInstance ||
    revision.author !== parent.author ||
    revision.plannerRef !== parent.plannerRef ||
    revision.policy.participation === "coordinate" ||
    JSON.stringify(revision.policy) !== JSON.stringify(parent.policy) ||
    revision.executors.some((p) => p.id !== "main" && p.id !== "checksum")
  )
    return;
  const step = revision.draft.steps.find((s) => s.stepId === id);
  if (!step) return;
  const before = parent.draft.steps.find((s) => s.stepId === id);
  if (!before) return;
  const expected = {
    ...before,
    dependsOn: step.dependsOn,
    executorProfileId: step.executorProfileId,
  };
  if (
    JSON.stringify({
      ...parent.draft,
      steps: parent.draft.steps.map((s) => (s === before ? expected : s)),
    }) !== JSON.stringify(revision.draft)
  )
    return;

  const profile = parent.executors?.find(
    (p) =>
      p.id === before.executorProfileId &&
      p.id !== "main" &&
      p.id !== "checksum",
  );
  if (profile && step.executorProfileId === "main")
    return {
      source: parent,
      profile,
      stepId: id,
      targetHash: revision.hash,
      distance: 1,
    };
  if (
    previous?.targetHash === parent.hash &&
    previous.distance + 1 < planWindow &&
    revision.draft.steps.some(
      (s) => s.stepId === previous.stepId && s.executorProfileId === "main",
    )
  )
    return {
      ...previous,
      targetHash: revision.hash,
      distance: previous.distance + 1,
    };
}
