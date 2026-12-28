import type {
  Implementation,
  WorkflowArtifact,
  WorkflowGraph,
} from "@corax/protocol";
import type { reportEvidence } from "./workflow-evidence.js";
export type VerifiedReport = NonNullable<ReturnType<typeof reportEvidence>>;

// Callers have already matched the terminal graph to its approved journal.
// An unconfirmed entry can point to an intent, never a creation receipt.
export function receiptAttempt(
  graph: WorkflowGraph,
  nodes: VerifiedReport["nodes"],
  receipt: WorkflowArtifact,
) {
  const node = nodes.find((n) => n.step.stepId === receipt.stepId);
  const attempt = node?.attempts.find((a) =>
    a.facts.some(
      (f) =>
        f.runId === graph.runId &&
        f.revisionId === graph.revisionId &&
        f.hash === graph.hash &&
        f.stepId === receipt.stepId &&
        f.attempt === a.number &&
        f.index === receipt.index &&
        f.state ===
          (receipt.action === "unconfirmed" ? "intent" : receipt.action) &&
        f.file === receipt.file &&
        f.sha256 === receipt.sha256,
    ),
  );
  if (node && attempt) return { step: node.step, attempt };
}

// File evidence can include both the creator and independent validators. A
// terminal step number alone cannot identify the attempt that has the receipt.
export function artifactAttempts(
  record: VerifiedReport,
  file: Implementation["files"][number],
) {
  if (file.step === null || file.evidence === null) return [];
  return record.graph.artifacts.flatMap((receipt) => {
    if (
      receipt.file !== file.path ||
      receipt.sha256 !== file.digest ||
      receipt.action === "unconfirmed"
    )
      return [];
    const match = receiptAttempt(record.graph, record.nodes, receipt);
    return match
      ? [{ action: receipt.action, index: receipt.index, ...match }]
      : [];
  });
}
