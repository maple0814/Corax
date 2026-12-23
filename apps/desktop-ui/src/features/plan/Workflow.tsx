import { useState } from "react";
import type { WorkflowGraph } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
export function Workflow({
  graph: g,
  assessment,
  exportReport,
  t,
}: Localized & {
  graph: WorkflowGraph;
  assessment?: import("@corax/protocol").WorkflowAssessment;
  exportReport?: (id: string) => Promise<string>;
}) {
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
        {new Date(g.generatedAt).toLocaleString()} · {g.runId}
      </small>
      {g.nodes.map((n) => (
        <div key={n.stepId} className="workflow-item">
          {n.dependsOn.length > 0 && (
            <div className="workflow-edge">
              {n.dependsOn.map((d) => (
                <a key={d} href={`#${g.runId}-${d}`}>
                  {d} ↘
                </a>
              ))}
            </div>
          )}
          <details
            id={`${g.runId}-${n.stepId}`}
            className={"workflow-node " + n.state}
            open={n.state === "failed"}
          >
            <summary>
              <b>
                {n.stepId} · {n.title}
              </b>
              <span>
                {t(n.state === "skipped" ? "flowSkipped" : `run_${n.state}`)} ·{" "}
                {n.ms} ms
              </span>
              <small>
                {n.harness} · {n.model} · {t("planRetry")} {n.retries.length}
              </small>
            </summary>
            <p>{n.description}</p>
            <code>
              {t("flowEvidence")} #{n.evidence || "—"}{" "}
              {n.retries.map((i) => "↻ #" + i).join(" ")}
            </code>
            {n.error && (
              <p role="alert">
                {t("flowFailure")} · {n.error}
              </p>
            )}
          </details>
        </div>
      ))}
      {g.status !== "completed" && <p>{t("flowRecover")}</p>}
      <h4>{t("planArtifacts")}</h4>
      {g.artifacts.length
        ? g.artifacts.map((a) => (
            <p key={a.index}>
              <code>
                #{a.index} · {a.stepId}
              </code>{" "}
              {t(
                a.action === "unconfirmed"
                  ? "flowUnconfirmed"
                  : `run_${a.action}`,
              )}{" "}
              · {a.file}
              <small>SHA-256 · {a.sha256}</small>
            </p>
          ))
        : "—"}
      <p>{t("flowNoCommands")}</p>
      {assessment && (
        <section aria-label={t("assessmentTitle")}>
          <h4>
            {t("assessmentTitle")} · {assessment.model}
          </h4>
          <strong>{t(`assessment_${assessment.result}`)}</strong>
          {assessment.summary && <p>{assessment.summary}</p>}
        </section>
      )}
      {g.comparison && (
        <details className="workflow-comparison">
          <summary>
            {t("compareRuns")} · {g.comparison.previousRunId.slice(0, 8)}
          </summary>
          {!g.comparison.steps.length && <p>{t("noDifferences")}</p>}
          {g.comparison.steps.map((s) => (
            <p key={s.stepId}>
              <code>{s.stepId}</code> ·{" "}
              {s.fields.map((field) => t(`diff_${field}`)).join(" · ")}
            </p>
          ))}
        </details>
      )}
      <small>
        {t("planChanges")} · {g.changes.join(" · ") || "—"}
      </small>
      {exportReport && (
        <footer>
          <button type="button" disabled={busy} onClick={() => void save()}>
            {t("flowExport")}
          </button>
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
