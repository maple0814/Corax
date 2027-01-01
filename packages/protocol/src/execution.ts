import { relayWorkerVersion } from "./steering.js";
import {
  isApiResponseReceipt,
  type ApiResponseReceipt,
} from "./api-observation.js";
import { nativeKey } from "./observation.js";
import {
  record,
  planId,
  digestText,
  scopedPath,
  shortText,
  MAX_PLAN_INPUT_BYTES,
  MAX_PLAN_INPUT_FILE_BYTES,
  MAX_PLAN_INPUT_FILES,
} from "./plan.js";
import { isCodexStepFailureCode } from "./codex-step-failure.js";
export * from "./codex-step-failure.js";
export type AttemptCommand = {
  type: "attempt.stop" | "attempt.retry";
  sessionId: string;
  revisionId: string;
  hash: string;
  runId: string;
  stepId: string;
  attempt: number;
};
export type RunCommand =
  | AttemptCommand
  | {
      type: "run.start" | "run.cancel";
      sessionId: string;
      revisionId: string;
      hash: string;
    };
export const runStates = [
  "started",
  "dispatch",
  "bound",
  "stopping",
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
export type InputReceipt = { file: string; bytes: number; sha256: string };
function validInputs(v: unknown): v is InputReceipt[] {
  if (!Array.isArray(v) || v.length > MAX_PLAN_INPUT_FILES) return false;
  let total = 0;
  const paths = new Set<string>();
  for (const item of v as unknown[]) {
    if (
      !record(item) ||
      Object.keys(item).length !== 3 ||
      !scopedPath(item.file) ||
      item.file.includes("/") ||
      paths.has(item.file) ||
      !digestText(item.sha256) ||
      !Number.isSafeInteger(item.bytes) ||
      Number(item.bytes) < 0 ||
      Number(item.bytes) > MAX_PLAN_INPUT_FILE_BYTES
    )
      return false;
    paths.add(item.file);
    total += Number(item.bytes);
  }
  return total <= MAX_PLAN_INPUT_BYTES;
}
export type RunFact = {
  apiResponse?: { callId: string; receipt: ApiResponseReceipt };
  inputs?: InputReceipt[];
  runId: string;
  revisionId: string;
  hash: string;
  index: number;
  state: RunState;
  stepId?: string;
  harness?: string;
  model?: string;
  attempt?: number;
  steer?: true;
  nativeTurn?: string;
  nativeThread?: string;
  callId?: string;
  file?: string;
  sha256?: string;
  detail?: string;
  identity?: string;
};
export const runEnded = (x: RunFact) =>
  !x.stepId &&
  ["completed", "cancelled", "interrupted", "failed"].includes(x.state);
export function isRunCommand(v: unknown): v is RunCommand {
  if (record(v) && (v.type === "attempt.stop" || v.type === "attempt.retry"))
    return (
      Object.keys(v).length === 7 &&
      planId(v.sessionId) &&
      planId(v.revisionId) &&
      digestText(v.hash) &&
      planId(v.runId) &&
      planId(v.stepId) &&
      Number.isInteger(v.attempt) &&
      Number(v.attempt) > 0 &&
      Number(v.attempt) <= 4
    );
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
        "nativeThread",
        "steer",
        "nativeTurn",
        "callId",
        "file",
        "sha256",
        "detail",
        "identity",
        "inputs",
        "apiResponse",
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
    ("steer" in v &&
      (v.steer !== true ||
        v.state !== "bound" ||
        v.harness !== "codex" ||
        (v.identity !== "0.177.4" && v.identity !== relayWorkerVersion) ||
        !nativeKey(v.nativeTurn) ||
        !nativeKey(v.nativeThread))) ||
    ("apiResponse" in v &&
      (v.state !== "succeeded" ||
        v.harness !== "api" ||
        !v.stepId ||
        !record(v.apiResponse) ||
        Object.keys(v.apiResponse).length !== 2 ||
        !planId(v.apiResponse.callId) ||
        !isApiResponseReceipt(v.apiResponse.receipt) ||
        (v.apiResponse.receipt.usage === null &&
          v.apiResponse.receipt.model === null))) ||
    ("inputs" in v && (v.state !== "dispatch" || !validInputs(v.inputs))) ||
    (v.detail !== undefined && !shortText(v.detail, 1024)) ||
    (v.state === "failed" &&
      isCodexStepFailureCode(v.detail) &&
      v.harness !== "codex") ||
    (v.identity !== undefined && !shortText(v.identity, 512))
  )
    return false;
  if (
    v.state !== "bound" &&
    (v.nativeThread !== undefined ||
      v.nativeTurn !== undefined ||
      v.callId !== undefined)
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
  if (v.state === "bound")
    return (
      v.file === undefined &&
      v.sha256 === undefined &&
      (v.harness === "codex"
        ? v.callId === undefined &&
          shortText(v.nativeThread, 128) &&
          shortText(v.nativeTurn, 128)
        : v.harness === "api" &&
          planId(v.callId) &&
          v.nativeThread === undefined &&
          v.nativeTurn === undefined)
    );
  if (["intent", "created", "verified"].includes(String(v.state)))
    return scopedPath(v.file) && digestText(v.sha256);
  return (
    v.file === undefined &&
    v.sha256 === undefined &&
    [
      "dispatch",
      "stopping",
      "retry",
      "failed",
      "succeeded",
      "cancelled",
    ].includes(String(v.state))
  );
}

export { consistentAttempts, inputsMatchStep } from "./workflow-attempts.js";
