import { Link } from "../../components/ui/Link.js";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import { FileReceipts, type FileEvidence } from "./FileReceipts.js";
import {
  executionLabel,
  executionError,
} from "../workbench/workflow-attempts.js";
import { useTimestamp } from "../preferences/runtime.js";
import { useState, type ReactNode } from "react";
import type { WorkflowGraph } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
export function Workflow({
  graph: g,
  comparisonVerified,
  nodes,
  open,
  inspect,
  sessionId,
  assessment,
  assessmentAction,
  assessmentMissing,
  exportReport,
  renderAttempts,
  t,
}: Localized &
  FileEvidence & {
    graph: WorkflowGraph;
    comparisonVerified?: boolean;
    assessment?: import("@corax/protocol").WorkflowAssessment;
    assessmentAction?: ReactNode;
    assessmentMissing?: boolean;
    exportReport?: (id: string) => Promise<string>;
    renderAttempts?: (stepId: string) => ReactNode;
  }) {
  const timestamp = useTimestamp();
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    if (!exportReport || busy) return;
    setBusy(true);
    try {
      setResult(await exportReport(g.runId));
    } catch {
      setResult("failed");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="workflow" aria-label={t("flowTitle")}>
      <header>
        <strong>{t("flowTitle")}</strong>
        <span>{t(`run_${g.status}`)}</span>
      </header>
      <small>
        {timestamp(g.generatedAt, true)} · {g.runId}
      </small>
      {g.nodes.map((n) => (
        <div key={n.stepId} className="workflow-item">
          {n.dependsOn.length > 0 && (
            <div className="workflow-edge">
              {n.dependsOn.map((d) => (
                <Link key={d} href={`#${g.runId}-${d}`}>
                  {d} ↘
                </Link>
              ))}
            </div>
          )}
          <Disclosure
            id={`${g.runId}-${n.stepId}`}
            className={"workflow-node " + n.state}
            open={n.state === "failed"}
          >
            <DisclosureTitle>
              <b>
                {n.stepId} · {n.title}
              </b>
              <span>
                {executionLabel(t, n.state, n.error)} · {n.ms} ms
              </span>
              <small>
                {n.harness} · {n.model} · {t("planRetry")} {n.retries.length}
              </small>
            </DisclosureTitle>
            <p>{n.description}</p>
            {renderAttempts && n.evidence ? (
              renderAttempts(n.stepId)
            ) : (
              <code>
                {t("flowEvidence")} #{n.evidence || "—"}{" "}
                {n.retries.map((i) => "↻ #" + i).join(" ")}
              </code>
            )}
            {n.error && (
              <p role="alert">{executionError(t, n.state, n.error)}</p>
            )}
          </Disclosure>
        </div>
      ))}
      {g.status !== "completed" && <p>{t("flowRecover")}</p>}
      <FileReceipts
        graph={g}
        t={t}
        nodes={nodes}
        open={open}
        inspect={inspect}
        sessionId={sessionId}
      />
      <p>{t("flowNoCommands")}</p>
      {assessmentMissing && !assessment && (
        <p role="status">{t("assessmentMissing")}</p>
      )}
      {assessment && (
        <section aria-label={t("assessmentTitle")}>
          <h4>
            {t("assessmentTitle")} · {assessment.model}
          </h4>
          <strong>{t(`assessment_${assessment.result}`)}</strong>
          {assessment.summary && <p>{assessment.summary}</p>}
          {assessmentAction}
        </section>
      )}
      {g.comparison && !comparisonVerified && (
        <p role="status">{t("workflowComparisonUnavailable")}</p>
      )}
      {g.comparison && comparisonVerified && (
        <Disclosure className="workflow-comparison">
          <DisclosureTitle>
            {t("compareRuns")} · {g.comparison.previousRunId.slice(0, 8)}
          </DisclosureTitle>
          {!g.comparison.steps.length && <p>{t("noDifferences")}</p>}
          {g.comparison.steps.map((s) => (
            <p key={s.stepId}>
              <code>{s.stepId}</code> ·{" "}
              {s.fields.map((field) => t(`diff_${field}`)).join(" · ")}
            </p>
          ))}
        </Disclosure>
      )}
      <small>
        {t("planChanges")} · {g.changes.join(" · ") || "—"}
      </small>
      {exportReport && (
        <footer>
          <Button type="button" disabled={busy} onClick={() => void save()}>
            {t("flowExport")}
          </Button>
          <small role="status">
            {result === "failed"
              ? t("flowExportFailed")
              : result
                ? t("flowSaved") + " " + result
                : t("flowPrivacy")}
          </small>
        </footer>
      )}
    </section>
  );
}
