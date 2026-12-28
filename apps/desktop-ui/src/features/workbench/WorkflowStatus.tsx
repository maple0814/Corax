import type { WorkflowIssue } from "@corax/protocol";
import type { Text } from "../../app/workbench.js";
import type { TranslationKey } from "../../i18n/index.js";
import type { projectFlow } from "./workflow-projection.js";

type WorkflowPhase = ReturnType<typeof projectFlow>["phase"];
type WorkflowProblem = Pick<WorkflowIssue, "code">;

export function workflowStatusLabel(
  issue: WorkflowProblem | undefined,
  phase: WorkflowPhase,
): TranslationKey {
  if (issue?.code === "legacy_plan") return "flowLegacy";
  if (issue) return "flowInconsistent";
  return `workflow_${phase}` as TranslationKey;
}

export function workflowStepsVisible(
  issue: WorkflowProblem | undefined,
  phase: WorkflowPhase,
) {
  return !issue && phase !== "incomplete";
}

export function WorkflowStatus({
  t,
  issue,
  phase,
}: {
  t: Text;
  issue: WorkflowProblem | undefined;
  phase: WorkflowPhase;
}) {
  return <strong>{t(workflowStatusLabel(issue, phase))}</strong>;
}
