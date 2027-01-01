import { steerableStep, relayWorkerVersion } from "./steering.js";
import type { PlanStep } from "./plan.js";
import type { RunFact } from "./execution.js";
import { isCodexStepFailureCode } from "./codex-step-failure.js";

type Attempt = {
  number: number;
  dispatched: boolean;
  bound: boolean;
  callId?: string;
  requiresCall?: boolean;
  relayWorker?: boolean;
  stopping?: string;
  terminal?: string;
  pending?: RunFact;
  inputs?: RunFact["inputs"];
  files: Set<string>;
};

function fresh(number: number): Attempt {
  return { number, dispatched: false, bound: false, files: new Set() };
}

export function inputsMatchStep(step: PlanStep, fact: RunFact) {
  if (fact.inputs === undefined) return true;
  const expected = step.workspaceScope.filter(
    (file) => !step.expectedArtifacts.includes(file),
  );
  return (
    fact.state === "dispatch" &&
    fact.stepId === step.stepId &&
    (expected.length === 0 || step.allowedCapabilities.includes("read")) &&
    fact.inputs.length === expected.length &&
    fact.inputs.every((input, i) => input.file === expected[i])
  );
}

// Replay in committed order. A crash may leave an intent without a receipt;
// it may never turn into a success or be completed by another attempt.
export function consistentAttempts(
  steps: readonly PlanStep[],
  events: readonly RunFact[],
) {
  const attempts = new Map<string, Attempt>();
  // A retry starts a new attempt, but cannot claim any previous call in this run.
  const bindings = new Set<string>();
  for (const f of events) {
    if (!f.stepId) continue;
    const step = steps.find((s) => s.stepId === f.stepId);
    if (
      !step ||
      (f.steer && !steerableStep(step, f.identity)) ||
      !inputsMatchStep(step, f) ||
      step.dependsOn.some((id) => attempts.get(id)?.terminal !== "succeeded")
    )
      return false;
    const a = attempts.get(f.stepId) ?? fresh(1);
    if (a.terminal || a.number !== f.attempt) return false;
    const relayWorker = f.identity === relayWorkerVersion;
    if (
      (relayWorker || a.relayWorker) &&
      (f.harness !== "codex" ||
        !["custom", "custom2"].includes(step.executorProfileId) ||
        (a.dispatched &&
          f.state !== "created" &&
          a.relayWorker !== relayWorker) ||
        (f.state === "succeeded" && !a.bound))
    )
      return false;
    attempts.set(f.stepId, a);
    if (f.state === "failed" || f.state === "cancelled") {
      // Input validation can fail before an executor is dispatched.
      // A native terminal diagnosis, however, belongs to a particular turn.
      if (
        isCodexStepFailureCode(f.detail) &&
        (f.state !== "failed" ||
          f.harness !== "codex" ||
          !a.bound ||
          a.stopping ||
          a.files.size)
      )
        return false;
      a.terminal = f.state;
      continue;
    }
    if (f.state === "dispatch") {
      if (a.dispatched) return false;
      a.dispatched = true;
      a.relayWorker = relayWorker;
      a.inputs = f.inputs;
      // Legacy v1 logs predate call IDs. A dispatch with an input receipt
      // comes from the newer API executor, which binds before generation.
      a.requiresCall = f.harness === "api" && f.inputs !== undefined;
      continue;
    }
    if (!a.dispatched) return false;
    if (f.state === "bound") {
      const key = JSON.stringify([f.nativeThread, f.nativeTurn, f.callId]);
      if (a.bound || a.files.size || bindings.has(key)) return false;
      bindings.add(key);
      a.bound = true;
      a.callId = f.callId;
      continue;
    }
    if (f.state === "retry") {
      if (
        a.files.size ||
        a.number > step.retryPolicy.maxRetries ||
        (a.stopping && a.stopping !== "retry_requested")
      )
        return false;
      attempts.set(f.stepId, fresh(a.number + 1));
      continue;
    }
    if (a.stopping) return false;
    if (f.state === "stopping") {
      if (
        a.files.size ||
        !["stop_requested", "retry_requested"].includes(f.detail ?? "")
      )
        return false;
      a.stopping = f.detail;
    } else if (f.state === "created") {
      if (
        !a.pending ||
        a.pending.file !== f.file ||
        a.pending.sha256 !== f.sha256
      )
        return false;
      a.pending = undefined;
    } else if (a.pending) return false;
    else if (f.state === "intent" || f.state === "verified") {
      if (!f.file || a.files.has(f.file)) return false;
      if (f.state === "verified" && a.inputs !== undefined) {
        const input = a.inputs.find((item) => item.file === f.file);
        if (!input || input.sha256 !== f.sha256) return false;
      }
      a.files.add(f.file);
      if (f.state === "intent") a.pending = f;
    } else if (f.state === "succeeded") {
      if (
        f.apiResponse &&
        (!a.requiresCall || f.apiResponse.callId !== a.callId)
      )
        return false;
      if (a.requiresCall && !a.bound) return false;
      a.terminal = f.state;
    } else return false;
  }
  return true;
}
