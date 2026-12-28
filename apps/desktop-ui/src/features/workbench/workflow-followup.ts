import type { WorkflowNode } from "@corax/protocol";
import type { Text } from "../../app/workbench.js";
import {
  attemptFactLabel,
  dispatchEvidence,
  executionLabel,
  type WorkflowAttempt,
} from "./workflow-attempts.js";
import type { projectFlow } from "./workflow-projection.js";

function interventionLines(t: Text, attempts: WorkflowAttempt[]) {
  if (
    !attempts.some(({ facts }) =>
      facts.some((f) => f.state === "stopping" || f.state === "retry"),
    )
  )
    return [];
  return attempts.map(({ number, facts }) => {
    const label = t("workflowAttempt").replace("{number}", String(number));
    const records = facts
      .filter((f) =>
        [
          "dispatch",
          "bound",
          "stopping",
          "retry",
          "cancelled",
          "failed",
          "succeeded",
        ].includes(f.state),
      )
      .map((f) => `${attemptFactLabel(t, f)} #${f.index}`);
    return `  ${label} · ${records.join(" → ")}`;
  });
}

// A node without a terminal fact points to its last observation. That record
// is not an interruption receipt; only the run has a confirmed outcome.
function stepOutcome(t: Text, node: WorkflowNode) {
  if (node.state === "interrupted") return t("followupNoOutcome");
  const state = executionLabel(t, node.state, node.error);
  return node.evidence ? `${state} #${node.evidence}` : state;
}

// Keep the approved order and cross-reference the report's graph order.
// Neither the worker's free text nor file names belong in a new user message.
export function workflowFollowup(
  t: Text,
  { final, nodes, terminalIndex }: ReturnType<typeof projectFlow>,
) {
  if (!final || !terminalIndex) return;
  const lines = [
    t("followupRequest"),
    t("followupRun")
      .replace("{run}", final.runId)
      .replace("{hash}", final.hash.slice(0, 12)) +
      ` · ${t(`run_${final.status}`)} #${terminalIndex}`,
    t("followupLegend"),
  ];
  for (const [i, { actual, attempts }] of nodes.entries()) {
    if (!actual) return;
    const graphIndex = final.nodes.findIndex((n) => n.stepId === actual.stepId);
    if (graphIndex < 0) return;
    const labels = [
      t("followupStep").replace("{number}", String(i + 1)),
      stepOutcome(t, actual),
    ];
    if (graphIndex !== i)
      labels.push(
        t("followupGraphStep").replace("{number}", String(graphIndex + 1)),
      );
    const interventions = interventionLines(t, attempts);
    if (
      attempts.length === 1 &&
      !interventions.length &&
      actual.state !== "succeeded"
    )
      labels.push(dispatchEvidence(t, attempts[0].facts));
    lines.push(labels.join(" · "), ...interventions);
    for (const a of final.artifacts) {
      if (a.stepId !== actual.stepId) continue;
      const owner = attempts.find(({ facts }) =>
        facts.some((f) => f.index === a.index),
      );
      if (!owner) return;
      const label = t("workflowAttempt").replace(
        "{number}",
        String(owner.number),
      );
      lines.push(
        `  ${label} · ${t(a.action === "unconfirmed" ? "flowUnconfirmed" : `run_${a.action}`)} #${a.index}`,
      );
    }
  }
  return lines.join("\n");
}
