import {
  isCodexStepFailureCode,
  type CodexStepFailureCode,
  type RunFact,
  type WorkflowNode,
} from "@corax/protocol";
import type { Text } from "../../app/workbench.js";
import type { Instance } from "./agent-projection.js";

export const attemptKey = (run: string, step: string, n: number) =>
  `${run}:${step}:${n}`;

export type WorkflowAttempt = {
  number: number;
  facts: RunFact[];
  evidence: number;
  status: RunFact["state"];
  target: { key: string } | "unbound" | "unavailable";
  unknownApiOutcome?: { callId: string; interruptedAt: number };
};

export function resultUnconfirmed(state: string, reason?: string | null) {
  return state === "failed" && reason === "executor_unknown";
}

const codexFailures = {
  executor_codex_limit: "stepCodexLimit",
  executor_codex_auth: "stepCodexAuth",
  executor_codex_connection: "stepCodexConnection",
  executor_codex_stream_open: "stepCodexStreamOpen",
  executor_codex_stream_lost: "stepCodexStreamLost",
  executor_codex_overloaded: "stepCodexOverloaded",
  executor_codex_request: "stepCodexRequest",
  executor_codex_internal: "stepCodexInternal",
} satisfies Record<CodexStepFailureCode, Parameters<Text>[0]>;

const failureMessages = new Map<string, Parameters<Text>[0]>([
  ["target_exists", "workflowTargetExists"],
  ["input_changed", "workflowInputChanged"],
  ["invalid_input", "stepInputInvalid"],
  ["input_limit", "stepInputLimit"],
  ["invalid_output", "stepOutputInvalid"],
  ["workspace_changed", "stepWorkspaceChanged"],
  ["verification_failed", "stepVerificationFailed"],
  ["provider_rejected", "provider_rejected"],
  ["executor_policy", "stepPolicy"],
  ["executor_interrupted", "stepInterrupted"],
  ["executor_start", "stepStartFailed"],
  ["executor_empty", "stepEmpty"],
  ["executor_failed", "stepExecutorFailed"],
  ["executor_tool", "stepTool"],
  ["stale_review", "stepApproval"],
  ["timeout", "stepTimeout"],
]);

export function executionError(
  t: Text,
  state: WorkflowNode["state"],
  reason?: string,
) {
  if (resultUnconfirmed(state, reason)) return t("executorUnconfirmed");
  if (state !== "failed" || !reason) return t("flowFailure");
  if (isCodexStepFailureCode(reason)) return t(codexFailures[reason]);
  return t(failureMessages.get(reason) ?? "flowFailure");
}

export function executionLabel(
  t: Text,
  state: RunFact["state"] | WorkflowNode["state"],
  reason?: string | null,
) {
  // This label is for steps and attempts. Only the run has an interruption receipt.
  if (state === "interrupted") return t("followupNoOutcome");
  if (resultUnconfirmed(state, reason)) return t("instance_unknown");
  return t(state === "skipped" ? "flowSkipped" : `run_${state}`);
}

export function workflowAttemptLabel(
  t: Text,
  attempt: Pick<WorkflowAttempt, "facts" | "status" | "unknownApiOutcome">,
) {
  if (attempt.unknownApiOutcome)
    return t("workflowApiOutcomeReview").replace(
      "{callId}",
      attempt.unknownApiOutcome.callId,
    );
  const last = attempt.facts.at(-1);
  return executionLabel(t, attempt.status, last?.detail);
}

export function attemptFactLabel(t: Text, fact: RunFact) {
  if (fact.state === "stopping") {
    if (fact.detail === "retry_requested") return t("followupRetry");
    if (fact.detail === "stop_requested") return t("followupStop");
  }
  return executionLabel(t, fact.state, fact.detail);
}

export function dispatchEvidence(t: Text, facts: readonly RunFact[]) {
  const sent = facts.find((f) => f.state === "dispatch");
  if (!sent) return t("stepNoDispatch");
  const dispatched = `${t("run_dispatch")} #${sent.index}`;
  if (sent.harness === "checksum") return dispatched;
  const bound = facts.find((f) => f.state === "bound");
  const receipt = bound
    ? `${t("run_bound")} #${bound.index}`
    : t("workflowUnbound");
  return `${dispatched} · ${receipt}`;
}

export function lateBindingEvidence(
  t: Text,
  request?: RunFact,
  last?: RunFact,
) {
  if (
    request?.state !== "stopping" ||
    last?.state !== "bound" ||
    request.index >= last.index
  )
    return;
  return `${attemptFactLabel(t, request)} #${request.index} · ${t("run_bound")} #${last.index}`;
}

// Only called after checking the ordered, revision-scoped log. A dispatch is
// evidence of an attempt, not proof that a remote runtime accepted it.
export function workflowAttempts(
  trace: RunFact[],
  instances: readonly Instance[],
  complete: boolean,
  terminal?: RunFact,
): WorkflowAttempt[] {
  const groups = new Map<number, RunFact[]>();
  for (const f of trace) {
    if (!f.attempt) continue;
    const facts = groups.get(f.attempt) ?? [];
    facts.push(f);
    groups.set(f.attempt, facts);
  }
  return Array.from(groups, ([number, facts]) => {
    const last = facts.at(-1)!;
    const receipt = facts.find((f) => f.state === "bound");
    const local = last.harness === "checksum" && facts[0].state === "dispatch";
    const unknownApiOutcome =
      terminal?.state === "interrupted" &&
      !terminal.stepId &&
      terminal.runId === last.runId &&
      terminal.revisionId === last.revisionId &&
      terminal.index > last.index &&
      last.state === "bound" &&
      last.harness === "api" &&
      receipt?.harness === "api" &&
      receipt.callId
        ? { callId: receipt.callId, interruptedAt: terminal.index }
        : undefined;
    const entry = {
      number,
      facts,
      evidence: last.index,
      unknownApiOutcome,
      status:
        last.state === "bound" && facts.some((f) => f.state === "stopping")
          ? ("stopping" as const)
          : last.state,
    };
    if (!receipt && !local) return { ...entry, target: "unbound" as const };
    const key = attemptKey(last.runId, last.stepId!, number);
    const matches = instances.filter((row) => row.key === key);
    const [item] = matches;
    if (
      matches.length !== 1 ||
      item.fact?.runId !== last.runId ||
      item.fact.revisionId !== last.revisionId ||
      item.fact.hash !== last.hash ||
      item.fact.stepId !== last.stepId ||
      item.fact.attempt !== number ||
      item.fact?.index !== last.index ||
      item.fact.state !== last.state ||
      item.model !== last.model ||
      item.fact.harness !== last.harness ||
      (complete && !item.end) ||
      (local
        ? item.role !== "local"
        : item.role !== "delegated" ||
          item.api !== (receipt?.harness === "api") ||
          item.thread !== (receipt?.nativeThread ?? receipt?.callId) ||
          item.turn !== receipt?.nativeTurn)
    )
      return { ...entry, target: "unavailable" as const };
    return { ...entry, target: { key: item.key } };
  });
}
