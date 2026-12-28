import type { Implementation, Opinion } from "@corax/protocol";
import { artifactAttempts, type VerifiedReport } from "./artifact-attempts.js";
import type { Text } from "../../app/workbench.js";

export function diagramFollowup(
  t: Text,
  report: Implementation,
  node: number,
  opinion?: Opinion,
  record?: VerifiedReport,
) {
  const { id, createdAt } = report;
  const action = report.actions[node];
  const file = report.files[action.file];
  const request =
    opinion?.id === id && opinion.node === node
      ? t(`diagramDraft_${opinion.decision}`)
      : t("diagramDraft");
  const draft = `${request} · ${t("diagramVersion")} ${createdAt} · ${id.slice(0, 12)} · ${file.path}:${action.line} · ${action.from} · ${file.digest.slice(0, 12)} · #${node + 1}`;
  if (
    report.source !== "workflow" ||
    !record ||
    record.graph.runId !== report.basis ||
    file.evidence === null
  )
    return draft;
  // Cite the exact file receipt, not the step terminal, unrelated verifier or sibling.
  const receipts = artifactAttempts(record, file).filter(
    (r) => r.index === file.evidence && r.step.stepId === file.step,
  );
  if (receipts.length !== 1) return draft;
  const [receipt] = receipts;
  const step = record.graph.nodes.findIndex((n) => n.stepId === file.step);
  if (step < 0) return draft;
  const reference = t(
    receipt.action === "created"
      ? "diagramCreatedReference"
      : "diagramVerifiedReference",
  )
    .replace("{run}", report.basis)
    .replace("{step}", String(step + 1))
    .replace("{attempt}", String(receipt.attempt.number))
    .replace("{index}", String(receipt.index));
  return `${draft}\n${reference}`;
}
