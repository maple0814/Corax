import type { Implementation, PlanRevision, RunFact } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { WorkPanel, Text } from "../../app/workbench.js";
import type { Instance } from "../workbench/agent-projection.js";
import {
  revisionEvidence,
  reportEvidence,
} from "../workbench/workflow-evidence.js";
import { projectFlow } from "../workbench/workflow-projection.js";
import { sameProject } from "../../runner/workspace.js";

// All addresses are scoped by the owning window's conversation key. They are
// never serialized into URLs, requests, local preferences or the DOM.
export const panels = {
  overview: ["panel", "refreshOverview", "refreshOverview", "refreshOverview"],
  diff: ["changes", "refreshDiff", "refreshDiff", "deskReview"],
  agents: ["robot", "instanceTitle", "panelAgents", "deskPanelAgentsDetail"],
  plans: ["compose", "deskPlans", "deskPlans", "deskPanelPlansDetail"],
  context: [
    "layers",
    "contextSources",
    "panelContext",
    "deskPanelContextDetail",
  ],
  workflow: ["workflow", "flowTitle", "panelFlow", "deskPanelWorkflowDetail"],
  trajectory: ["clock", "deskTrail", "deskTrail", "deskPanelTrajectoryDetail"],
  implementation: [
    "diagram",
    "diagramTitle",
    "panelDiagram",
    "deskPanelImplementationDetail",
  ],
  evidence: [
    "changes",
    "panelEvidence",
    "panelChanges",
    "deskPanelEvidenceDetail",
  ],
  activity: ["activity", "activity", "activity", "deskPanelActivityDetail"],
} as const;
export type Revision = Pick<PlanRevision, "revisionId" | "hash">;
export type Run = Revision & { runId: string };
export type Attempt = Run & { stepId: string; attempt: number };
export type Receipt = Attempt & {
  index: number;
  file: string;
  sha256: string;
  state: RunFact["state"];
};
export type Agent = { key: string; firstSeq: number };
export type Snapshot = {
  id: string;
  basis: string;
  createdAt: string;
  file: string;
  digest: string;
  node: number;
};
export type Resource =
  | { kind: "panel"; panel: WorkPanel }
  | ({ kind: "plan" } & Revision)
  | ({ kind: "run" } & Run)
  | ({ kind: "attempt" } & Attempt)
  | ({ kind: "file" } & Receipt)
  | ({ kind: "agent" | "input" } & Agent)
  | ({ kind: "diagram" } & Snapshot);
export const resourceViews = {
  plan: ["plans", "deskPlan"],
  run: ["workflow", "panelFlow"],
  attempt: ["trajectory", "deskAttempt"],
  file: ["evidence", "deskReceipt"],
  agent: ["agents", "deskAgent"],
  input: ["context", "panelContext"],
  diagram: ["implementation", "panelDiagram"],
} as const;
export const surface = (r: Resource): WorkPanel =>
  r.kind === "panel" ? r.panel : resourceViews[r.kind][0];
export function resourceKey(r: Resource) {
  const k = r.kind;
  switch (r.kind) {
    case "panel":
      return r.panel;
    case "input":
    case "agent":
      return JSON.stringify([k, r.key, r.firstSeq]);
    case "diagram":
      return JSON.stringify([k, r.id, r.createdAt, r.basis]);
    case "plan":
      return JSON.stringify([k, r.revisionId, r.hash]);
    case "run":
      return JSON.stringify([k, r.revisionId, r.hash, r.runId]);
    default:
      return JSON.stringify([
        k,
        r.revisionId,
        r.hash,
        r.runId,
        r.stepId,
        r.attempt,
        ...(r.kind === "file" ? [r.index, r.state, r.file, r.sha256] : []),
      ]);
  }
}
export function resourceTitle(r: Resource, t: Text) {
  if (r.kind === "panel") return t(panels[r.panel][2]);
  const label = t(resourceViews[r.kind][1]);
  switch (r.kind) {
    case "plan":
      return `${label} · ${r.hash.slice(0, 8)}`;
    case "run":
      return `${label} · ${r.runId.slice(-8)}`;
    case "attempt":
      return `${r.stepId} · ${t("workflowAttempt").replace("{number}", String(r.attempt))}`;
    case "file":
      return `${r.file.split(/[\\/]/).at(-1)} · #${r.index}`;
    case "diagram":
      return `${label} · ${r.id.slice(-6)} · #${r.node + 1}`;
    default:
      return `${label} · #${r.firstSeq}`;
  }
}
export const planAddress = ({ revisionId, hash }: Revision): Resource => ({
  kind: "plan",
  revisionId,
  hash,
});
export function attemptAddress(f?: RunFact) {
  if (!f?.stepId || !f.attempt) return;
  const { runId, revisionId, hash, stepId, attempt } = f;
  return { kind: "attempt" as const, runId, revisionId, hash, stepId, attempt };
}
export function fileAddress(f?: RunFact) {
  const at = attemptAddress(f);
  if (
    at &&
    f?.file &&
    f.sha256 &&
    (f.state === "created" || f.state === "verified")
  )
    return {
      ...at,
      kind: "file" as const,
      file: f.file,
      sha256: f.sha256,
      index: f.index,
      state: f.state,
    };
}
export function agentAddress(x: Instance, kind: "agent" | "input" = "agent") {
  if (x.firstSeq) return { kind, key: x.key, firstSeq: x.firstSeq };
}
export function diagramAddress(r: Implementation, node: number) {
  const file = r.files[r.actions[node]?.file];
  if (file)
    return {
      kind: "diagram" as const,
      id: r.id,
      basis: r.basis,
      createdAt: r.createdAt,
      file: file.path,
      digest: file.digest,
      node,
    };
}
function unique<T>(items: readonly T[] | undefined, match: (x: T) => boolean) {
  const hits = items?.filter(match);
  return hits?.length === 1 ? hits[0] : undefined;
}
export function resolveAgent(c: ConversationUiState, r: Agent) {
  const x = unique(c.instances, (a) => a.key === r.key);
  if (x?.firstSeq === r.firstSeq) return x;
}
export function resolvePlan(
  c: ConversationUiState,
  workspace: string | undefined,
  r: Revision,
) {
  const v = unique(c.plans, (p) => p.revision.revisionId === r.revisionId);
  if (
    !workspace ||
    !c.sessionId ||
    !c.threadId ||
    !v ||
    v.revision.sessionId !== c.sessionId ||
    v.revision.hash !== r.hash ||
    !sameProject(workspace, v.revision.workspace)
  )
    return;
  const evidence = revisionEvidence(c, v);
  const flow = projectFlow(v, evidence.facts, evidence.graph, c.instances);
  const invalid = !!evidence.issue || flow.phase === "incomplete";
  const runId = invalid ? undefined : evidence.facts[0]?.runId;
  return { view: v, flow, invalid, runId, evidence };
}
export function resolveAttempt(
  c: ConversationUiState,
  workspace: string | undefined,
  r: Attempt,
) {
  const plan = resolvePlan(c, workspace, r);
  if (!plan || plan.runId !== r.runId) return;
  const node = unique(plan.flow.nodes, (v) => v.step.stepId === r.stepId);
  const at = unique(node?.attempts, (a) => a.number === r.attempt);
  if (!node || !at) return;
  const target = at.target;
  const item =
    typeof target === "string"
      ? undefined
      : unique(c.instances, (x) => x.key === target.key);
  return { at, item, node };
}
export function resolveDiagram(
  c: ConversationUiState,
  workspace: string | undefined,
  r: Snapshot,
) {
  const report = unique(c.implementations, (x) => x.id === r.id);
  if (
    !workspace ||
    !report ||
    report.sessionId !== c.sessionId ||
    report.createdAt !== r.createdAt ||
    report.basis !== r.basis
  )
    return;
  const f = report.files[report.actions[r.node]?.file];
  if (!f || f.path !== r.file || f.digest !== r.digest) return;
  if (report.source === "workflow") {
    const evidence = reportEvidence(c, report);
    if (!evidence || !sameProject(workspace, evidence.workspace)) return;
  }
  return report;
}
