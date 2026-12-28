import type { WorkflowGraph } from "./workflow.js";

export const orchestrationModes = ["manual", "suggest", "auto"] as const;
export const participationModes = [
  "coordinate",
  "adaptive",
  "selfFirst",
] as const;
export const reportModes = ["manual", "workflow", "changes"] as const;
export type ReporterChoice = { instanceId: string; model: string };
export function isReporterModel(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-zA-Z0-9_./:[\]-]{1,128}$/.test(value) &&
    !/^(?:remote:|api:|codex:default$)/.test(value)
  );
}
export function isReporterChoice(v: unknown): v is ReporterChoice {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return (
    Object.keys(o).length === 2 &&
    typeof o.instanceId === "string" &&
    /^codex:[a-f0-9]{32}$/.test(o.instanceId) &&
    isReporterModel(o.model)
  );
}
export type AgentPolicy = {
  version: 1;
  mode: (typeof orchestrationModes)[number];
  participation: (typeof participationModes)[number];
  parallel: number;
  threshold: number;
  report: (typeof reportModes)[number];
  reporter?: ReporterChoice;
};
export const defaultPolicy: Readonly<AgentPolicy> = Object.freeze({
  version: 1,
  mode: "suggest",
  participation: "adaptive",
  parallel: 3,
  threshold: 80,
  report: "workflow",
});

// Whether a model opinion is applicable, not whether a request was sent.
// A local report remains available for cancelled and interrupted workflows.
export function expectsAssessment(
  policy: AgentPolicy | undefined,
  graph: WorkflowGraph,
) {
  return (
    (graph.status === "completed" || graph.status === "failed") &&
    policy?.report !== "manual" &&
    (policy?.report !== "changes" ||
      graph.artifacts.some((a) => a.action === "created"))
  );
}
export type PolicyCommand =
  { type: "policy.get" } | { type: "policy.set"; policy: AgentPolicy };
export function isAgentPolicy(v: unknown): v is AgentPolicy {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v as Record<string, unknown>;
  return (
    (o.reporter === undefined
      ? Object.keys(o).length === 6
      : Object.keys(o).length === 7 &&
        o.report !== "manual" &&
        isReporterChoice(o.reporter)) &&
    o.version === 1 &&
    orchestrationModes.some((k) => k === o.mode) &&
    participationModes.some((k) => k === o.participation) &&
    reportModes.some((k) => k === o.report) &&
    Number.isInteger(o.parallel) &&
    Number(o.parallel) >= 1 &&
    Number(o.parallel) <= 3 &&
    Number.isInteger(o.threshold) &&
    Number(o.threshold) >= 50 &&
    Number(o.threshold) <= 100
  );
}
export function isPolicyCommand(
  v: Record<string, unknown>,
): v is PolicyCommand {
  return (
    (v.type === "policy.get" && Object.keys(v).length === 1) ||
    (v.type === "policy.set" &&
      Object.keys(v).length === 2 &&
      isAgentPolicy(v.policy))
  );
}
