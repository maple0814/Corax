import { isPlanView, type PlanView } from "@corax/protocol";
import type { Text } from "../../app/workbench.js";
export type StepProposal = {
  session: string;
  revision: string;
  hash: string;
  step: string;
  draft: string;
};
export function proposeStep(
  t: Text,
  view: PlanView,
  id: string,
): StepProposal | undefined {
  if (
    !isPlanView(view) ||
    view.review?.decision !== "approved" ||
    view.review.actor !== "local_user"
  )
    return;
  const { revisionId, sessionId, hash, draft } = view.revision;
  const step = draft.steps.find((s) => s.stepId === id);
  if (
    !step ||
    step.dependsOn.length ||
    draft.steps.filter((s) => s.stepId === id).length !== 1
  )
    return;
  const text = [
    "/corax orchestrate " + step.title,
    step.description,
    t("planScope") + " · " + (step.workspaceScope.join(", ") || "—"),
    t("planArtifacts") + " · " + (step.expectedArtifacts.join(", ") || "—"),
    t("planCriteria") + " · " + step.acceptanceCriteria.join(" · "),
    t("treeSourceStep") + " · " + hash + " / " + step.stepId,
  ].join("\n");
  if (text.length > 4096 || /[\p{Bidi_Control}]/u.test(text)) return;
  return {
    session: sessionId,
    revision: revisionId,
    hash,
    step: step.stepId,
    draft: text,
  };
}
export function proposalCurrent(
  t: Text,
  source: StepProposal,
  view?: PlanView,
) {
  if (
    !view ||
    source.session !== view.revision.sessionId ||
    source.revision !== view.revision.revisionId ||
    source.hash !== view.revision.hash
  )
    return false;
  return proposeStep(t, view, source.step)?.draft === source.draft;
}

export function canPickTree(
  t: Text,
  pick: boolean | StepProposal,
  conversation: import("../../app/conversation-state.js").ConversationUiState,
  busy: boolean,
) {
  if (typeof pick === "boolean") return pick && !conversation.sessionId;
  return (
    !busy &&
    conversation.sessionId === pick.session &&
    !conversation.invalidPlan &&
    !conversation.historyReadOnly &&
    proposalCurrent(t, pick, conversation.plans?.at(-1)) &&
    !conversation.facts?.some((f) => f.revisionId === pick.revision) &&
    !conversation.workflows?.some((g) => g.revisionId === pick.revision) &&
    !conversation.workflowIssues?.some((i) => i.revisionId === pick.revision)
  );
}
