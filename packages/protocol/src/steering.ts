import { nativeKey } from "./observation.js";
import {
  digestText,
  planId,
  record,
  shortText,
  type PlanStep,
} from "./plan.js";
import type { AttemptCommand, RunFact } from "./execution.js";

export const steeringLimit = 512;
export type SteeringTarget = Omit<AttemptCommand, "type" | "sessionId"> & {
  nativeThread: string;
  nativeTurn: string;
};
export type SteerCommand = SteeringTarget & {
  type: "attempt.steer";
  sessionId: string;
  text: string;
};
export type SteeringStatus = "pending" | "accepted" | "refused" | "unknown";
export type SteeringReceipt = SteeringTarget & { status: SteeringStatus };
export const relayWorkerVersion = "codex@0.180.0/worker-v1";
export function steerableStep(step: PlanStep, version = "0.177.4") {
  return (
    (version === relayWorkerVersion
      ? ["custom", "custom2"].includes(step.executorProfileId)
      : version === "0.177.4" && step.executorProfileId === "codex") &&
    step.allowedCapabilities.length === 1 &&
    step.allowedCapabilities[0] === "read" &&
    step.expectedArtifacts.length === 0
  );
}
function target(x: Record<string, unknown>) {
  return (
    planId(x.runId) &&
    planId(x.revisionId) &&
    digestText(x.hash) &&
    planId(x.stepId) &&
    Number.isInteger(x.attempt) &&
    Number(x.attempt) >= 1 &&
    Number(x.attempt) <= 4 &&
    nativeKey(x.nativeThread) &&
    nativeKey(x.nativeTurn)
  );
}
export function isSteerCommand(x: unknown): x is SteerCommand {
  return (
    record(x) &&
    Object.keys(x).length === 10 &&
    x.type === "attempt.steer" &&
    target(x) &&
    planId(x.sessionId) &&
    shortText(x.text, steeringLimit) &&
    x.text === x.text.trim() &&
    !/\p{Cc}/u.test(x.text)
  );
}
export function isSteeringReceipt(x: unknown): x is SteeringReceipt {
  return (
    record(x) &&
    Object.keys(x).length === 8 &&
    target(x) &&
    ["pending", "accepted", "refused", "unknown"].some((s) => x.status === s)
  );
}
export function matchesSteering(f: RunFact, x: SteeringTarget) {
  return (
    f.state === "bound" &&
    f.steer === true &&
    f.runId === x.runId &&
    f.revisionId === x.revisionId &&
    f.hash === x.hash &&
    f.stepId === x.stepId &&
    f.attempt === x.attempt &&
    f.nativeThread === x.nativeThread &&
    f.nativeTurn === x.nativeTurn
  );
}
