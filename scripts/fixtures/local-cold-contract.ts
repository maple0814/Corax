import { isNativeModel, record } from "@corax/protocol";

const coldStages = ["seed", "resume", "return", "reopen"] as const;
export const coldModels = [
  "sunhub/gpt-6.2-astra",
  "sunhub/gpt-6.3-astra",
] as const;
export type ColdStage = (typeof coldStages)[number];
export const coldScenarios = ["marker", "workflow", "roundtrip", "f1"] as const;
export type ColdScenario = (typeof coldScenarios)[number];
export function stagesFor(scenario: ColdScenario): readonly ColdStage[] {
  return scenario === "roundtrip" || scenario === "f1"
    ? coldStages
    : ["seed", "resume", "reopen"];
}
export function modelFor(stage: Exclude<ColdStage, "reopen">) {
  return coldModels[stage === "resume" ? 1 : 0];
}
export const coldModes = [
  "real",
  "synthetic",
  "wrong-answer",
  "history",
  "exit",
  "late-tool",
  "wrong-scope",
] as const;
export type ColdMode = (typeof coldModes)[number];
export const coldReasons = [
  "assertion",
  "protocol",
  "native_history",
  "unexpected_rpc",
  "tool",
  "native_failure",
  "input",
  "answer",
  "timeout",
  "child_exit",
  "cleanup",
  "proposal",
  "receipt",
] as const;
export type ColdReason = (typeof coldReasons)[number];
export class ColdFailure extends Error {
  constructor(readonly reason: ColdReason) {
    super(reason);
  }
}
export type ColdCounts = {
  requests: number;
  threads: number;
  turns: number;
  history: number;
  inputs: number;
  echoes: number;
  markerInputs: number;
  priorAnswerInputs: number;
  completed: number;
  interrupts?: number;
  interrupted?: number;
  carrier: string | null;
  markerDigest: string | null;
  workflowDigest?: string;
  inputTurn: string | null;
  model: string | null;
};
export type ColdFrame =
  | {
      version: 1;
      type: "ready";
      port: number;
      token: string;
      nativePid: number;
    }
  | { version: 1; type: "crashing"; counts: ColdCounts }
  | { version: 1; type: "snapshot"; id: number; counts: ColdCounts }
  | {
      version: 1;
      type: "stopped";
      counts: ColdCounts;
      failure: ColdReason | null;
    }
  | { version: 1; type: "failure"; reason: ColdReason };
export type ColdInput =
  | { version: 1; type: "snapshot"; id: number }
  | { version: 1; type: "stop" }
  | { version: 1; type: "crash" };
const integer = (v: unknown, max = 10000): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max;
export function isColdCounts(v: unknown): v is ColdCounts {
  return (
    record(v) &&
    [
      "requests",
      "threads",
      "turns",
      "history",
      "inputs",
      "echoes",
      "markerInputs",
      "priorAnswerInputs",
      "completed",
    ].every((k) => integer(v[k])) &&
    (v.interrupts === undefined || integer(v.interrupts, 1)) &&
    (v.interrupted === undefined || integer(v.interrupted, 1)) &&
    (v.carrier === null ||
      (typeof v.carrier === "string" && /^[a-f0-9]{64}$/.test(v.carrier))) &&
    (v.markerDigest === null ||
      (typeof v.markerDigest === "string" &&
        /^[a-f0-9]{64}$/.test(v.markerDigest))) &&
    (v.workflowDigest === undefined ||
      (typeof v.workflowDigest === "string" &&
        /^[a-f0-9]{64}$/.test(v.workflowDigest))) &&
    (v.inputTurn === null ||
      (typeof v.inputTurn === "string" &&
        /^[a-f0-9]{64}$/.test(v.inputTurn))) &&
    (v.model === null || isNativeModel(v.model))
  );
}
export function isColdFrame(v: unknown): v is ColdFrame {
  if (!record(v) || v.version !== 1) return false;
  if (v.type === "ready")
    return (
      integer(v.port, 65535) &&
      v.port > 0 &&
      integer(v.nativePid, 2 ** 31 - 1) &&
      v.nativePid > 1 &&
      typeof v.token === "string" &&
      /^[a-f0-9]{48}$/.test(v.token)
    );
  if (v.type === "crashing")
    return Object.keys(v).length === 3 && isColdCounts(v.counts);
  if (v.type === "snapshot") return integer(v.id, 8) && isColdCounts(v.counts);
  if (v.type === "stopped")
    return (
      isColdCounts(v.counts) &&
      (v.failure === null || coldReasons.some((r) => r === v.failure))
    );
  return v.type === "failure" && coldReasons.some((r) => r === v.reason);
}
export function isColdInput(v: unknown): v is ColdInput {
  if (!record(v) || v.version !== 1) return false;
  return (
    ((v.type === "stop" || v.type === "crash") &&
      Object.keys(v).length === 2) ||
    (v.type === "snapshot" && Object.keys(v).length === 3 && integer(v.id, 8))
  );
}
