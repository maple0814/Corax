import { Workflow } from "./Workflow.js";
import { useState } from "react";
import type { PlanView, ReviewDecision, RunFact } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";
import "./plan.css";
export type ReviewAction = (
  plan: PlanView,
  decision: ReviewDecision | "start",
) => Promise<boolean>;
export function PlanReview({
  t,
  view,
  disabled,
  onReview,
  graph,
  issue,
  assessment,
  exportReport,
  facts = [],
}: Localized & {
  assessment?: import("@corax/protocol").WorkflowAssessment;
  issue?: import("@corax/protocol").WorkflowIssue;
  graph?: import("@corax/protocol").WorkflowGraph;
  exportReport?: (id: string) => Promise<string>;
  facts?: RunFact[];
  view: PlanView;
  disabled: boolean;
  onReview: ReviewAction;
}) {
  const [saving, setSaving] = useState(false),
    [failed, setFailed] = useState(false);
  const { revision: r, review } = view;
  async function decide(decision: ReviewDecision | "start") {
    if (saving || disabled) return;
    setSaving(true);
    try {
      setFailed(!(await onReview(view, decision)));
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="plan-sheet" aria-label={t("reviewPlan")}>
      <header>
        <b>{t("reviewPlan")}</b>
        <span>{review ? t(review.decision) : t("awaitingReview")}</span>
      </header>
      <h3>{r.draft.summary}</h3>
      {r.draft.risks.length > 0 && (
        <p className="plan-risk">
          {t("planRisks")} · {r.draft.risks.join(" · ")}
        </p>
      )}
      <p>
        {t("plannerLabel")} · {r.author}
      </p>
      {r.executors?.map((x) => (
        <small key={x.id}>
          {x.id} · {x.provider} / {x.model} · {x.harness} {x.version}
        </small>
      ))}
      <ol>
        {r.draft.steps.map((step) => (
          <li key={step.stepId}>
            <strong>{step.title}</strong>
            <small>
              {step.stepId} · {step.executorProfileId} ·{" "}
              {step.allowedCapabilities
                .map((cap) => t(cap === "create" ? "createFiles" : "readOnly"))
                .join(" + ")}
            </small>
            <p>{step.description}</p>
            {step.dependsOn.length > 0 && (
              <p>
                {t("planRequires")} · {step.dependsOn.join(", ")}
              </p>
            )}
            <p>
              {t("planCriteria")} · {step.acceptanceCriteria.join(" · ")}
            </p>
            {step.workspaceScope.length > 0 && (
              <p>
                {t("planScope")} · <code>{step.workspaceScope.join(", ")}</code>
              </p>
            )}
            {step.expectedArtifacts.length > 0 && (
              <p>
                {t("planArtifacts")} ·{" "}
                <code>{step.expectedArtifacts.join(", ")}</code>
              </p>
            )}
            <small>
              {t("planTimeout")} {step.timeout}
              {t("secondsUnit")} · {t("planRetry")}{" "}
              {step.retryPolicy.maxRetries}
            </small>
          </li>
        ))}
      </ol>
      <details>
        <summary>
          {t("planRevision")} · {r.hash.slice(0, 12)} · {r.author}
        </summary>
        <p>
          {new Date(r.createdAt).toLocaleString()} · {r.workspace}
        </p>
        <code>
          {r.revisionId}
          <br />
          {r.hash}
        </code>
        {r.parentId && (
          <p>
            {t("planChanges")} · {r.parentId}
            <br />
            {r.changes.join(" · ") || "—"}
          </p>
        )}
        {review && (
          <p>
            {t("reviewedBy")} · {new Date(review.at).toLocaleString()}
          </p>
        )}
      </details>
      {!review && !disabled && (
        <footer>
          {(["approved", "revision_requested", "rejected"] as const).map(
            (decision) => (
              <button
                key={decision}
                type="button"
                disabled={saving}
                onClick={() => void decide(decision)}
              >
                {t(
                  decision === "approved"
                    ? "approvePlan"
                    : decision === "rejected"
                      ? "rejectPlan"
                      : "revisePlan",
                )}
              </button>
            ),
          )}
        </footer>
      )}
      {review?.decision === "revision_requested" && <p>{t("revisionHint")}</p>}
      {review?.decision === "approved" &&
        !disabled &&
        !graph &&
        !issue &&
        !facts.length && (
          <footer>
            <button
              type="button"
              disabled={saving}
              onClick={() => void decide("start")}
            >
              {t("runStart")}
            </button>
          </footer>
        )}
      {issue && (
        <p role="alert">
          {t(issue.code === "legacy_plan" ? "flowLegacy" : "flowInconsistent")}
        </p>
      )}
      {graph && (
        <Workflow
          t={t}
          graph={graph}
          assessment={
            assessment?.runId === graph.runId ? assessment : undefined
          }
          exportReport={exportReport}
        />
      )}
      {facts.length > 0 && (
        <details open={!graph}>
          <summary aria-live="polite">
            {t("runLog")} · {t(`run_${facts.at(-1)!.state}`)}
          </summary>
          {facts.map((f) => (
            <p key={f.index}>
              <code>
                {f.index} {f.stepId} {f.model}
              </code>{" "}
              · {t(`run_${f.state}`)} {f.file} {f.sha256} {f.detail}
            </p>
          ))}
        </details>
      )}
      {failed && <p role="alert">{t(review ? "runRefused" : "staleReview")}</p>}
    </section>
  );
}
