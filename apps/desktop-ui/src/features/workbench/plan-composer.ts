import { consistentJournal } from "./run-journal.js";
import {
  runEnded,
  type PlanView,
  type RunFact,
  type WorkflowGraph,
  type WorkflowIssue,
} from "@corax/protocol";

export function latestUserRequest(
  messages: readonly {
    role: string;
    text: string;
    imported?: boolean;
    delivery?: string;
  }[],
) {
  return [...messages]
    .reverse()
    .find(
      (message) =>
        message.role === "user" && !message.imported && !message.delivery,
    )?.text;
}

export function planRevisionDraft(request: string | undefined) {
  const text = request?.trim();
  if (!text) return "/corax orchestrate ";
  return /^\s*\/corax\s+(?:orchestrate|delegate|parallel)(?:\s|$)/.test(text)
    ? text
    : `/corax orchestrate ${text}`;
}

export function planLocksComposer(
  plan: PlanView | undefined,
  workflows: readonly WorkflowGraph[] = [],
  issues: readonly WorkflowIssue[] = [],
  facts: readonly RunFact[] = [],
) {
  if (
    !plan ||
    plan.review?.decision === "revision_requested" ||
    plan.review?.decision === "rejected"
  )
    return false;
  if (plan.review?.decision !== "approved") return true;
  const revisionId = plan.revision.revisionId;
  const log = facts.filter((fact) => fact.revisionId === revisionId);
  const last = log.at(-1);
  if (last && !last.stepId && runEnded(last) && consistentJournal(plan, log))
    return false;
  return (
    !workflows.some((graph) => graph.revisionId === revisionId) &&
    !issues.some((issue) => issue.revisionId === revisionId)
  );
}
