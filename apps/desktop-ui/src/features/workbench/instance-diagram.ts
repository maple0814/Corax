import type { Implementation, RunFact } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { sameProject } from "../../runner/workspace.js";
import type { Instance } from "./agent-projection.js";
import { artifactAttempts } from "./artifact-attempts.js";
import { reportEvidence } from "./workflow-evidence.js";

export type FilePosition = { report: Implementation; node: number };

function sameReceipt(a: RunFact, b: RunFact) {
  return (
    a.index === b.index &&
    a.state === b.state &&
    a.runId === b.runId &&
    a.revisionId === b.revisionId &&
    a.hash === b.hash &&
    a.stepId === b.stepId &&
    a.attempt === b.attempt &&
    a.harness === b.harness &&
    a.model === b.model &&
    a.identity === b.identity &&
    a.file === b.file &&
    a.sha256 === b.sha256
  );
}

function firstNode(report: Implementation, receipt: RunFact) {
  const file = report.files.findIndex(
    (f) => f.path === receipt.file && f.digest === receipt.sha256,
  );
  if (file < 0) return;
  const node = report.actions.findIndex((a) => a.file === file);
  if (node >= 0) return { file: report.files[file], node, receipt };
}

// The first source node is a reading position, not a claim that it ran.
// Search in commit order, once per selection, not once per displayed file.
export function instanceDiagrams(
  c: ConversationUiState,
  workspace: string | undefined,
  item: Instance,
) {
  const links = new Map<number, FilePosition>();
  if (
    !workspace ||
    !c.threadId ||
    !c.sessionId ||
    !item.end ||
    !item.fact ||
    !c.instances?.includes(item) ||
    !item.files?.length
  )
    return links;
  const pending = item.files.filter(
    (f, index, files) =>
      (f.state === "created" || f.state === "verified") &&
      !files.some((other, j) => index !== j && other.index === f.index),
  );
  const versions = c.implementations ?? [];
  for (
    let i = versions.length - 1;
    i >= 0 && links.size < pending.length;
    i--
  ) {
    const report = versions[i];
    if (
      report.source !== "workflow" ||
      report.basis !== item.fact.runId ||
      versions.some((other, j) => i !== j && other.id === report.id)
    )
      continue;
    const candidates = pending
      .filter((f) => !links.has(f.index))
      .map((f) => firstNode(report, f))
      .filter((entry) => entry !== undefined);
    if (!candidates.length) continue;
    const record = reportEvidence(c, report);
    if (!record || !sameProject(workspace, record.workspace)) continue;
    for (const { file, node, receipt: f } of candidates) {
      const receipts = artifactAttempts(record, file);
      if (
        receipts.some(
          ({ attempt, action, index }) =>
            action === f.state &&
            index === f.index &&
            typeof attempt.target === "object" &&
            attempt.target.key === item.key &&
            attempt.facts.some((fact) => sameReceipt(fact, f)),
        )
      )
        links.set(f.index, { report, node });
    }
  }
  return links;
}
