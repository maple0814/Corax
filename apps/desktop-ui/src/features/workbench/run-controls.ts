import {
  steerableStep,
  matchesSteering,
  isSteerCommand,
  type SteerCommand,
} from "@corax/protocol";
import type { AttemptCommand, RunFact } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { Instance } from "./agent-projection.js";
import { attemptKey } from "./workflow-attempts.js";

export function runPlan(c: ConversationUiState, fact?: RunFact) {
  if (!fact) return;
  return c.plans?.find(
    (p) =>
      p.revision.sessionId === c.sessionId &&
      p.revision.revisionId === fact.revisionId &&
      p.revision.hash === fact.hash &&
      p.review?.decision === "approved",
  )?.revision;
}

export function cancellableRun(c: ConversationUiState) {
  if (c.runStop && c.runStop !== "refused") return;
  const run = c.activeRun;
  if (!run || c.historyReadOnly || c.runGaps?.includes(run.revisionId)) return;
  const revision = runPlan(c, run);
  if (revision && revision === c.plans?.at(-1)?.revision) return run;
}

// Both the button and the handler check the current attempt. A reference
// captured before a retry, a journal gap or a group switch is not authority.
export function controllableStep(c: ConversationUiState, row?: Instance) {
  const run = cancellableRun(c);
  const f = row?.fact;
  if (
    !run ||
    !row ||
    !f ||
    row.end ||
    row.state !== "running" ||
    run.runId !== f.runId ||
    run.revisionId !== f.revisionId ||
    run.hash !== f.hash ||
    !(
      f.state === "bound" ||
      (f.state === "dispatch" && f.harness === "checksum")
    )
  )
    return;
  return runPlan(c, f)?.draft.steps.find((s) => s.stepId === f.stepId);
}

export function acceptsIntervention(
  c: ConversationUiState,
  cmd: AttemptCommand,
) {
  const key = attemptKey(cmd.runId, cmd.stepId, cmd.attempt);
  const row = c.instances?.find((x) => x.key === key);
  const step = controllableStep(c, row);
  return (
    !!step &&
    cmd.sessionId === c.sessionId &&
    cmd.revisionId === row?.fact?.revisionId &&
    cmd.hash === row.fact.hash &&
    (cmd.type === "attempt.stop" || cmd.attempt <= step.retryPolicy.maxRetries)
  );
}

export function canClarify(c: ConversationUiState, row: Instance) {
  const step = controllableStep(c, row);
  const fact = row.fact;
  const action = c.attemptActions?.get(row.key);
  return !!(
    c.sessionId &&
    step &&
    steerableStep(step, fact?.identity) &&
    fact?.steer &&
    fact.nativeThread &&
    fact.nativeTurn &&
    fact.attempt &&
    fact.stepId &&
    !row.steering &&
    (!action || action === "refused")
  );
}

export function acceptsSteering(c: ConversationUiState, cmd: SteerCommand) {
  const row = c.instances?.find(
    (x) => x.key === attemptKey(cmd.runId, cmd.stepId, cmd.attempt),
  );
  return (
    !!row?.fact &&
    canClarify(c, row) &&
    isSteerCommand(cmd) &&
    c.sessionId === cmd.sessionId &&
    matchesSteering(row.fact, cmd)
  );
}
