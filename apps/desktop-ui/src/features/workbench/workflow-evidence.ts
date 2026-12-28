import {
  expectsAssessment,
  matchesComparison,
  sourceName,
  type Implementation,
  type PlanView,
  type WorkflowGraph,
  type WorkflowIssue,
} from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { projectFlow } from "./workflow-projection.js";
import { reporterTarget } from "./reporter-target.js";

// Scope by revision first. Filtering mismatched hashes out of the journal
// would make a conflicting run look like an approved plan that never started.
function runEvidence(c: ConversationUiState, view: PlanView) {
  const { revisionId, hash, sessionId, policy, author } = view.revision;
  const facts = c.facts?.filter((f) => f.revisionId === revisionId) ?? [];
  const graphs = c.workflows?.filter((g) => g.revisionId === revisionId) ?? [];
  const issue = c.workflowIssues?.find((g) => g.revisionId === revisionId);
  const graph = graphs[0];
  const graphHashMismatch = graphs.some((g) => g.hash !== hash);
  const runs = new Set([...facts, ...graphs].map((item) => item.runId));
  const reused = (item: { runId: string; revisionId: string }) =>
    item.revisionId !== revisionId && runs.has(item.runId);
  if (
    sessionId !== c.sessionId ||
    c.runGaps?.includes(revisionId) ||
    graphs.length > 1 ||
    graphHashMismatch ||
    issue ||
    c.facts?.some(reused) ||
    c.workflows?.some(reused) ||
    c.workflowIssues?.some(reused)
  ) {
    const conflict: Pick<WorkflowIssue, "code"> = {
      code: "graph_inconsistent",
    };
    return { facts, issue: !graph && issue?.hash === hash ? issue : conflict };
  }
  const eligible = graph && expectsAssessment(policy, graph);
  const opinions = eligible
    ? c.assessments?.filter((a) => a.runId === graph.runId)
    : undefined;
  const opinion = opinions?.length === 1 ? opinions[0] : undefined;
  const assessment =
    opinion &&
    opinion.revisionId === revisionId &&
    opinion.hash === hash &&
    opinion.model === (policy?.reporter?.model ?? author)
      ? opinion
      : undefined;
  // A missing receipt cannot distinguish pending work from lost history.
  const assessmentMissing = !!policy && !!eligible && !assessment;
  return { facts, graph, assessment, assessmentMissing };
}

function verifyComparison(
  c: ConversationUiState,
  view: PlanView,
  graph: WorkflowGraph,
) {
  const bases = c.comparisonBases?.filter(
    (b) => b.runId === graph.runId && b.revisionId === graph.revisionId,
  );
  if (bases?.length !== 1) return false;
  const { previous } = bases[0];
  if (
    previous.runId !== graph.comparison?.previousRunId ||
    previous.revisionId === graph.revisionId
  )
    return false;
  const plans = c.plans?.filter(
    (p) => p.revision.revisionId === previous.revisionId,
  );
  if (
    plans?.length !== 1 ||
    plans[0].revision.workspace !== view.revision.workspace
  )
    return false;
  const prior = runEvidence(c, plans[0]);
  const baseline = prior.graph;
  return (
    !!baseline &&
    baseline.hash === previous.hash &&
    baseline.runId === previous.runId &&
    !!projectFlow(plans[0], prior.facts, baseline).final &&
    matchesComparison(baseline, graph)
  );
}

export function revisionEvidence(c: ConversationUiState, view: PlanView) {
  const evidence = runEvidence(c, view);
  const { graph } = evidence;
  if (!graph?.comparison) return { ...evidence, comparisonVerified: undefined };
  return { ...evidence, comparisonVerified: verifyComparison(c, view, graph) };
}

export function reportEvidence(c: ConversationUiState, report: Implementation) {
  if (report.source !== "workflow" || report.sessionId !== c.sessionId) return;
  const matches = c.workflows?.filter((g) => g.runId === report.basis);
  if (matches?.length !== 1) return;
  const plans = c.plans?.filter(
    (p) => p.revision.revisionId === matches[0].revisionId,
  );
  if (plans?.length !== 1) return;
  const [view] = plans;
  const { facts, graph, assessment, assessmentMissing, comparisonVerified } =
    revisionEvidence(c, view);
  if (!graph || graph.status !== report.status) return;
  const flow = projectFlow(view, facts, graph, c.instances);
  if (!flow.final) return;
  const receipts = graph.artifacts.filter((a) => a.action !== "unconfirmed");
  const reportPaths = new Set(report.files.map((file) => file.path));
  const missingSourceReceipt = receipts
    .filter((receipt) => sourceName(receipt.file))
    .some((receipt) => !reportPaths.has(receipt.file));
  if (!report.gaps.includes("source_partial") && missingSourceReceipt) return;
  if (
    report.retries !== graph.nodes.reduce((n, x) => n + x.retries.length, 0) ||
    report.changes !== receipts.filter((a) => a.action === "created").length ||
    report.files.some((file) => {
      const matching = receipts.filter((a) => a.file === file.path);
      const receipt = matching[0];
      return receipt
        ? file.step !== receipt.stepId ||
            file.evidence !== receipt.index ||
            matching.some((a) => file.digest !== a.sha256)
        : file.step !== null || file.evidence !== null;
    })
  )
    return;
  return {
    graph,
    assessment,
    reporter: assessment && reporterTarget(c, view, assessment),
    assessmentMissing,
    comparisonVerified,
    summary: view.revision.draft.summary,
    workspace: view.revision.workspace,
    nodes: flow.nodes,
  };
}
