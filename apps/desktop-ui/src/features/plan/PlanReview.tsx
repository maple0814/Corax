import { proposeStep, type StepProposal } from "../worktrees/step-proposal.js";
import { WorktreeBaseline } from "../plan/WorktreeBaseline.js";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import { ResourceLink } from "../desk/Links.js";
import { planAddress } from "../desk/resources.js";
import { Workflow } from "./Workflow.js";
import { projectFlow } from "../workbench/workflow-projection.js";
import { stepName } from "../workbench/workflow-assignments.js";
import { executorName, plannerName } from "../workbench/plan-identity.js";
import { AssignmentDiff } from "../workbench/WorkflowRevision.js";
import {
  attemptFactLabel,
  executionError,
} from "../workbench/workflow-attempts.js";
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
  plans,
  disabled,
  onReview,
  onReturn,
  onTreeStep,
  graph,
  comparisonVerified,
  issue,
  assessment,
  assessmentMissing,
  exportReport,
  facts = [],
}: Localized & {
  assessment?: import("@corax/protocol").WorkflowAssessment;
  assessmentMissing?: boolean;
  issue?: Pick<import("@corax/protocol").WorkflowIssue, "code">;
  graph?: import("@corax/protocol").WorkflowGraph;
  comparisonVerified?: boolean;
  exportReport?: (id: string) => Promise<string>;
  facts?: RunFact[];
  view: PlanView;
  plans?: PlanView[];
  disabled: boolean;
  onReview: ReviewAction;
  onTreeStep?: (step: StepProposal) => void;
  onReturn?: (request: string) => void;
}) {
  const [saving, setSaving] = useState(false),
    [failed, setFailed] = useState(false);
  const { revision: r, review } = view;
  const flow = projectFlow(view, facts, graph);
  const incomplete = issue || flow.phase === "incomplete";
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
    <section
      data-message-id={JSON.stringify(["revision", r.revisionId, r.hash])}
      className="plan-sheet"
      data-revision-id={r.revisionId}
      aria-label={t("reviewPlan")}
    >
      <header>
        <b>{t("reviewPlan")}</b>
        <span>{review ? t(review.decision) : t("awaitingReview")}</span>
      </header>
      <h3>{r.draft.summary}</h3>
      <WorktreeBaseline t={t} revision={r} />
      <ResourceLink t={t} to={planAddress(r)}>
        {t("deskOpenPlan")}
      </ResourceLink>
      {r.policy && (
        <p>
          {t(`policy_${r.policy.mode}`)} ·{" "}
          {t(`policy_${r.policy.participation}`)} · {t("policyParallel")}{" "}
          {r.policy.parallel}
        </p>
      )}
      {r.draft.risks.length > 0 && (
        <p className="plan-risk">
          {t("planRisks")} · {r.draft.risks.join(" · ")}
        </p>
      )}
      <p>
        {t("plannerLabel")} · {plannerName(r)}
      </p>
      {r.draft.steps.some((s) => s.expectedArtifacts.length > 0) && (
        <p>{t("planCreateBoundary")}</p>
      )}
      {r.policy?.reporter && (
        <p>
          {t("policyReporter")} · Codex / {r.policy.reporter.model}
          <small>{t("reporterFacts")}</small>
        </p>
      )}
      {r.executors?.map((x) => (
        <small key={x.id}>{executorName(r, x.id, true)}</small>
      ))}
      {!review && plans && <AssignmentDiff t={t} revision={r} plans={plans} />}
      <ol>
        {r.draft.steps.map((step) => {
          const transfer =
            onTreeStep && !disabled && !graph && !issue && !facts.length
              ? proposeStep(t, view, step.stepId)
              : undefined;
          return (
            <li key={step.stepId}>
              <strong>{stepName(step)}</strong>
              <small>
                {executorName(r, step.executorProfileId)} ·{" "}
                {step.allowedCapabilities
                  .map((cap) =>
                    t(cap === "create" ? "createFiles" : "readOnly"),
                  )
                  .join(" + ")}
              </small>
              <p>{step.description}</p>
              {step.dependsOn.length > 0 && (
                <p>
                  {t("planRequires")} ·{" "}
                  {step.dependsOn
                    .map((id) => {
                      const dependency = r.draft.steps.find(
                        (s) => s.stepId === id,
                      );
                      return dependency ? stepName(dependency) : id;
                    })
                    .join(", ")}
                </p>
              )}
              <p>
                {t("planCriteria")} · {step.acceptanceCriteria.join(" · ")}
              </p>
              {step.workspaceScope.length > 0 && (
                <p>
                  {t("planScope")} ·{" "}
                  <code>{step.workspaceScope.join(", ")}</code>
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
              {transfer && onTreeStep && (
                <Button
                  type="button"
                  disabled={saving}
                  onClick={() => onTreeStep(transfer)}
                >
                  {t("treeStepDraft")}
                </Button>
              )}
            </li>
          );
        })}
      </ol>
      <Disclosure>
        <DisclosureTitle>
          {t("planRevision")} · {r.hash.slice(0, 12)} · {plannerName(r)}
        </DisclosureTitle>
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
            {t(review.actor === "policy_auto" ? "policy_auto" : "reviewedBy")} ·{" "}
            {new Date(review.at).toLocaleString()}
          </p>
        )}
      </Disclosure>
      {!review && !disabled && (
        <footer>
          {(["approved", "revision_requested", "rejected"] as const).map(
            (decision) => (
              <Button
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
              </Button>
            ),
          )}
          {onReturn && r.policy && (
            <Button
              disabled={saving}
              title={t("skipDelegation")}
              onClick={async () => {
                setSaving(true);
                try {
                  if (await onReview(view, "rejected"))
                    onReturn(t("selfPrefix") + r.draft.summary);
                  else setFailed(true);
                } finally {
                  setSaving(false);
                }
              }}
            >
              {t("selfInstead")}
            </Button>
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
            <Button
              type="button"
              disabled={saving}
              onClick={() => void decide("start")}
            >
              {t("runStart")}
            </Button>
          </footer>
        )}
      {incomplete && (
        <p role="alert">
          {t(issue?.code === "legacy_plan" ? "flowLegacy" : "flowInconsistent")}
        </p>
      )}
      {!incomplete && flow.final && (
        <Workflow
          t={t}
          graph={flow.final}
          nodes={flow.nodes}
          comparisonVerified={comparisonVerified}
          assessmentMissing={assessmentMissing}
          assessment={
            assessment?.runId === flow.final.runId ? assessment : undefined
          }
          exportReport={exportReport}
        />
      )}
      {facts.length > 0 && (
        <Disclosure open={!graph}>
          <DisclosureTitle aria-live="polite">
            {t("runLog")} ·{" "}
            {incomplete
              ? t("workflow_incomplete")
              : attemptFactLabel(t, facts.at(-1)!)}
          </DisclosureTitle>
          {facts.map((f) => (
            <p key={f.index}>
              <code>
                {f.index} {f.stepId} {f.model}
              </code>{" "}
              · {attemptFactLabel(t, f)} {f.file} {f.sha256}{" "}
              {f.stepId &&
                f.state === "failed" &&
                executionError(t, f.state, f.detail)}
              {f.stepId && f.state === "succeeded" && f.detail}
            </p>
          ))}
        </Disclosure>
      )}
      {failed && <p role="alert">{t(review ? "runRefused" : "staleReview")}</p>}
    </section>
  );
}
