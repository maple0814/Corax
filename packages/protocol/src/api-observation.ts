import { isRemoteModel } from "./model-ref.js";
import { record } from "./plan.js";

export type ApiUsage = {
  input: number;
  output: number;
  total: number;
  cachedInput?: number;
  reasoning?: number;
  window?: number;
};
export type ApiResponseReceipt = {
  model: string | null;
  usage: ApiUsage | null;
};
export type ApiObservation = {
  version: 1;
  kind: "api";
  responses: ApiResponseReceipt[];
  origin?: never;
  nativeThread?: never;
  nativeTurn?: never;
};

const count = (v: unknown): v is number =>
  Number.isSafeInteger(v) && Number(v) >= 0;
export function isApiUsage(v: unknown): v is ApiUsage {
  return (
    record(v) &&
    Object.keys(v).every((key) =>
      [
        "input",
        "output",
        "total",
        "cachedInput",
        "reasoning",
        "window",
      ].includes(key),
    ) &&
    count(v.input) &&
    count(v.output) &&
    count(v.total) &&
    BigInt(v.input) + BigInt(v.output) === BigInt(v.total) &&
    (v.reasoning === undefined ||
      (count(v.reasoning) && v.reasoning <= v.output)) &&
    (v.window === undefined || (count(v.window) && v.window > 0)) &&
    (v.cachedInput === undefined ||
      (count(v.cachedInput) && v.cachedInput <= v.input))
  );
}
export function isApiResponseReceipt(v: unknown): v is ApiResponseReceipt {
  return (
    record(v) &&
    Object.keys(v).length === 2 &&
    (v.model === null || isRemoteModel(v.model)) &&
    (v.usage === null || isApiUsage(v.usage))
  );
}
export function isApiObservation(v: unknown): v is ApiObservation {
  return (
    record(v) &&
    Object.keys(v).length === 3 &&
    v.version === 1 &&
    v.kind === "api" &&
    Array.isArray(v.responses) &&
    v.responses.length >= 1 &&
    v.responses.length <= 2 &&
    v.responses.every(isApiResponseReceipt)
  );
}
