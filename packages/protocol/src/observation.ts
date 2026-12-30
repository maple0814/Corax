import { digestText, planId, record, shortText } from "./plan.js";
import { isReporterModel } from "./policy.js";
import { isApiObservation, type ApiObservation } from "./api-observation.js";
export type Usage = {
  input: number;
  total: number;
  window: number | null;
  output?: number;
  cachedInput?: number;
  cumulativeInput?: number;
  cumulativeOutput?: number;
  cumulativeCachedInput?: number;
  cumulativeReasoning?: number;
};
export type ObservationOrigin = {
  runId: string;
  stepId: string;
  attempt: number;
  thread: string;
  turn: string;
};
export type ReporterObservation = {
  version: 1;
  kind: "reporter";
  origin?: never;
  nativeThread: string;
  nativeTurn: string;
  runId: string;
  revisionId: string;
  hash: string;
  model: string;
} & (
  | { phase: "bound" | "compacted" | "detached" }
  | { phase: "usage"; usage: Usage }
);
export type Observation =
  | ApiObservation
  | ReporterObservation
  | ({
      origin?: ObservationOrigin;
      version: 1;
      nativeThread: string;
      nativeTurn: string;
    } & (
      | { kind: "usage"; usage: Usage }
      | { kind: "compacted" }
      | {
          kind: "child";
          source?: "native_subagent";
          parent: string;
          model: string | null;
          status: "running" | "completed" | "failed" | "interrupted";
          progress?: string;
          result?: string;
        }
    ));
const count = (v: unknown): v is number =>
  Number.isSafeInteger(v) && Number(v) >= 0;
export const nativeKey = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_.:-]{1,128}$/.test(v);
export function isUsage(v: unknown): v is Usage {
  return (
    record(v) &&
    Object.keys(v).every((key) =>
      [
        "input",
        "total",
        "window",
        "output",
        "cachedInput",
        "cumulativeInput",
        "cumulativeOutput",
        "cumulativeCachedInput",
        "cumulativeReasoning",
      ].includes(key),
    ) &&
    count(v.input) &&
    count(v.total) &&
    v.total >= v.input &&
    (v.window === null || (count(v.window) && v.window > 0)) &&
    (v.output === undefined || count(v.output)) &&
    (v.cachedInput === undefined ||
      (count(v.cachedInput) && v.cachedInput <= v.input)) &&
    (v.cumulativeInput === undefined || count(v.cumulativeInput)) &&
    (v.cumulativeOutput === undefined || count(v.cumulativeOutput)) &&
    (v.cumulativeReasoning === undefined ||
      (count(v.cumulativeReasoning) &&
        count(v.cumulativeOutput) &&
        v.cumulativeReasoning <= v.cumulativeOutput)) &&
    (v.cumulativeCachedInput === undefined ||
      (count(v.cumulativeCachedInput) &&
        v.cumulativeInput !== undefined &&
        v.cumulativeCachedInput <= v.cumulativeInput))
  );
}
function isOrigin(v: unknown): v is ObservationOrigin {
  return (
    record(v) &&
    Object.keys(v).length === 5 &&
    planId(v.runId) &&
    planId(v.stepId) &&
    Number.isSafeInteger(v.attempt) &&
    Number(v.attempt) >= 1 &&
    Number(v.attempt) <= 4 &&
    nativeKey(v.thread) &&
    nativeKey(v.turn)
  );
}
export function isObservation(v: unknown): v is Observation {
  if (record(v) && v.kind === "api") return isApiObservation(v);
  if (
    !record(v) ||
    v.version !== 1 ||
    !nativeKey(v.nativeThread) ||
    !nativeKey(v.nativeTurn)
  )
    return false;
  if (v.kind === "reporter")
    return (
      !("origin" in v) &&
      planId(v.runId) &&
      planId(v.revisionId) &&
      digestText(v.hash) &&
      isReporterModel(v.model) &&
      (v.phase === "usage"
        ? Object.keys(v).length === 10 && isUsage(v.usage)
        : Object.keys(v).length === 9 &&
          (v.phase === "bound" ||
            v.phase === "compacted" ||
            v.phase === "detached"))
    );
  if ("origin" in v && !isOrigin(v.origin)) return false;
  const n = Object.keys(v).length - ("origin" in v ? 1 : 0);
  if (v.kind === "usage") return n === 5 && isUsage(v.usage);
  if (v.kind === "compacted") return n === 4;
  return (
    v.kind === "child" &&
    n >= 7 &&
    n <= 10 &&
    (v.source === undefined || v.source === "native_subagent") &&
    nativeKey(v.parent) &&
    v.parent !== v.nativeThread &&
    (v.model === null || shortText(v.model, 128)) &&
    ["running", "completed", "failed", "interrupted"].includes(
      String(v.status),
    ) &&
    typeof v.status === "string" &&
    (v.progress === undefined || shortText(v.progress, 2_000)) &&
    (v.result === undefined || shortText(v.result, 8_000))
  );
}
export function inputWindow(usage?: Usage) {
  if (!isUsage(usage) || !usage.window || usage.input > usage.window) return;
  return {
    // A displayed integer doubles as a threshold. Multiplying a safe token
    // count by 100 can exceed Number's exact range before division.
    percent: Number((BigInt(usage.input) * 100n) / BigInt(usage.window)),
    remaining: usage.window - usage.input,
  };
}
