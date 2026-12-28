import { digestText, planId, record } from "./plan.js";

export type InspectRequest = {
  type: "workflow.inspect";
  sessionId: string;
  runId: string;
  hash: string;
  index: number;
};
export type Inspection = Pick<InspectRequest, "runId" | "hash" | "index"> & {
  observedAt: string;
  state: "matches" | "differs" | "missing" | "unavailable";
};
function reference(v: Record<string, unknown>) {
  return (
    planId(v.runId) &&
    digestText(v.hash) &&
    Number.isSafeInteger(v.index) &&
    Number(v.index) > 0 &&
    Number(v.index) <= 4096
  );
}
export function isInspectRequest(v: unknown): v is InspectRequest {
  return (
    record(v) &&
    Object.keys(v).length === 5 &&
    v.type === "workflow.inspect" &&
    planId(v.sessionId) &&
    reference(v)
  );
}
export function isInspection(v: unknown): v is Inspection {
  return (
    record(v) &&
    Object.keys(v).length === 5 &&
    reference(v) &&
    typeof v.observedAt === "string" &&
    v.observedAt.length <= 40 &&
    Number.isFinite(Date.parse(v.observedAt)) &&
    ["matches", "differs", "missing", "unavailable"].some((s) => v.state === s)
  );
}
