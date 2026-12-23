import { record, planId, digestText, scopedPath, shortText } from "./plan.js";
export type RunCommand = {
  type: "run.start" | "run.cancel";
  sessionId: string;
  revisionId: string;
  hash: string;
};
export const runStates = [
  "started",
  "dispatch",
  "retry",
  "intent",
  "created",
  "verified",
  "succeeded",
  "failed",
  "cancelled",
  "interrupted",
  "completed",
] as const;
export type RunState = (typeof runStates)[number];
export type RunFact = {
  runId: string;
  revisionId: string;
  hash: string;
  index: number;
  state: RunState;
  stepId?: string;
  harness?: string;
  model?: string;
  attempt?: number;
  file?: string;
  sha256?: string;
  detail?: string;
  identity?: string;
};
export const runEnded = (x: RunFact) =>
  !x.stepId &&
  ["completed", "cancelled", "interrupted", "failed"].includes(x.state);
export function isRunCommand(v: unknown): v is RunCommand {
  return (
    record(v) &&
    Object.keys(v).length === 4 &&
    (v.type === "run.start" || v.type === "run.cancel") &&
    planId(v.sessionId) &&
    planId(v.revisionId) &&
    digestText(v.hash)
  );
}
export function isRunFact(v: unknown): v is RunFact {
  if (
    !record(v) ||
    !Object.keys(v).every((k) =>
      [
        "runId",
        "revisionId",
        "hash",
        "index",
        "state",
        "stepId",
        "harness",
        "model",
        "attempt",
        "file",
        "sha256",
        "detail",
        "identity",
      ].includes(k),
    ) ||
    !planId(v.runId) ||
    !planId(v.revisionId) ||
    !digestText(v.hash) ||
    !Number.isSafeInteger(v.index) ||
    Number(v.index) < 1 ||
    !runStates.some((s) => s === v.state)
  )
    return false;
  if (
    (v.detail !== undefined && !shortText(v.detail, 1024)) ||
    (v.identity !== undefined && !shortText(v.identity, 512))
  )
    return false;
  if (v.stepId === undefined)
    return (
      ["started", "completed", "failed", "interrupted", "cancelled"].includes(
        String(v.state),
      ) &&
      v.file === undefined &&
      v.sha256 === undefined &&
      v.harness === undefined &&
      v.model === undefined &&
      v.attempt === undefined
    );
  if (
    !planId(v.stepId) ||
    !planId(v.harness) ||
    !shortText(v.model, 128) ||
    !Number.isSafeInteger(v.attempt) ||
    Number(v.attempt) < 1 ||
    Number(v.attempt) > 4
  )
    return false;
  if (["intent", "created", "verified"].includes(String(v.state)))
    return scopedPath(v.file) && digestText(v.sha256);
  return (
    v.file === undefined &&
    v.sha256 === undefined &&
    ["dispatch", "retry", "failed", "succeeded", "cancelled"].includes(
      String(v.state),
    )
  );
}
