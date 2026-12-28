import type { PlanRevision, PlanStep, PlanView } from "@corax/protocol";
import { executorName, plannedExecutor } from "./plan-identity.js";

export function stepName(step: PlanStep) {
  return `${step.stepId} · ${step.title}`;
}

export function downstreamOf(steps: readonly PlanStep[], id: string) {
  const downstream = new Set([id]);
  for (const current of downstream) {
    for (const step of steps) {
      if (step.dependsOn.includes(current)) downstream.add(step.stepId);
    }
  }
  return downstream;
}

function assignment(r: PlanRevision, step: PlanStep, details: boolean) {
  return {
    executor: executorName(r, step.executorProfileId, details),
    dependencies: step.dependsOn.join(", ") || "—",
  };
}

// An adjacent revision in a bounded replay is not necessarily the parent.
export function assignmentChanges(r: PlanRevision, plans: readonly PlanView[]) {
  const matches = plans.filter(
    ({ revision: p }) => p.revisionId === r.parentId,
  );
  const parent = matches[0]?.revision;
  if (
    !parent ||
    matches.length !== 1 ||
    parent.sessionId !== r.sessionId ||
    parent.workspace !== r.workspace ||
    parent.revisionId === r.revisionId
  )
    return;
  const old = new Map(parent.draft.steps.map((s) => [s.stepId, s]));
  const current = new Map(r.draft.steps.map((s) => [s.stepId, s]));
  if (
    old.size !== parent.draft.steps.length ||
    current.size !== r.draft.steps.length
  )
    return;
  return [...new Set([...old.keys(), ...current.keys()])].flatMap((id) => {
    const a = old.get(id),
      b = current.get(id);
    const from = a && plannedExecutor(parent, a.executorProfileId);
    const to = b && plannedExecutor(r, b.executorProfileId);
    const details =
      from?.profile?.harness !== to?.profile?.harness ||
      from?.profile?.version !== to?.profile?.version;
    if (
      a &&
      b &&
      !details &&
      from?.id === to?.id &&
      from?.connection === to?.connection &&
      from?.profile?.provider === to?.profile?.provider &&
      from?.profile?.model === to?.profile?.model &&
      a.dependsOn.length === b.dependsOn.length &&
      a.dependsOn.every((key, i) => key === b.dependsOn[i])
    )
      return [];
    return [
      {
        id,
        before: a && assignment(parent, a, details),
        after: b && assignment(r, b, details),
      },
    ];
  });
}
