import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import { Dropdown } from "../../components/ui/Dropdown.js";
import { ResourceLink } from "../desk/Links.js";
import { planAddress, type Revision } from "../desk/resources.js";
import { useDesk, useTabPosition } from "../desk/use-desk.js";
import { useState } from "react";
import type { LocalizedView } from "../../app/workbench.js";
import { AssignmentDiff, EditNode, type Adjust } from "./WorkflowRevision.js";
import { stepName } from "./workflow-assignments.js";
import { executorName } from "./plan-identity.js";
import { NativeActivity } from "./NativeActivity.js";
import { AttemptEvidence } from "./AttemptEvidence.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { Workflow } from "../plan/Workflow.js";
import { projectFlow } from "./workflow-projection.js";
import { revisionEvidence } from "./workflow-evidence.js";
import { reporterTarget } from "./reporter-target.js";
import { ReporterLink } from "./ReporterLink.js";
import { workflowFollowup } from "./workflow-followup.js";
import { executionLabel } from "./workflow-attempts.js";
import { revisionSummary } from "./workflow-summary.js";
import { sameProject } from "../../runner/workspace.js";
import { canReceiveDraft, type FollowupDraft } from "./followup-draft.js";
import { WorkflowStatus, workflowStepsVisible } from "./WorkflowStatus.js";
export type { Adjust } from "./WorkflowRevision.js";
export function WorkflowPanel({
  t,
  language,
  connected,
  conversation: c,
  workspace,
  open,
  adjust,
  inspect,
  draft,
}: LocalizedView & {
  connected: boolean;
  conversation: ConversationUiState;
  workspace?: string;
  open: (id: string) => void;
  adjust?: Adjust;
  inspect?: import("./ImplementationPanel.js").DiagramApi;
  draft?: FollowupDraft;
}) {
  const saved = useDesk()?.current?.position?.revision;
  const [selected, select] = useState<Revision | undefined>(saved);
  const matches = c.plans?.filter(
    (v) => v.revision.revisionId === selected?.revisionId,
  );
  const view = !selected
    ? c.plans?.at(-1)
    : matches?.length === 1 && matches[0].revision.hash === selected.hash
      ? matches[0]
      : undefined;
  // An unset selection follows new proposals, even after switching panels.
  useTabPosition({ revision: selected });
  if (selected && !view)
    return (
      <div className="desk-doc">
        <p role="status">{t("deskLost")}</p>
        <Button
          type="button"
          className="desk-link"
          onClick={() => select(undefined)}
        >
          {t("deskLatest")}
        </Button>
      </div>
    );
  const nativeLog = (
    <NativeActivity
      t={t}
      language={language}
      connected={connected}
      conversation={c}
      open={open}
      expanded={!view}
    />
  );
  if (!view) return <div className="agent-monitor">{nativeLog}</div>;
  const r = view.revision;
  const {
    facts,
    graph,
    issue,
    assessment,
    assessmentMissing,
    comparisonVerified,
  } = revisionEvidence(c, view);
  const flow = projectFlow(view, facts, graph, c.instances);
  const { phase, nodes, final } = flow;
  const question =
    draft &&
    c.threadId &&
    sameProject(draft.workspace, r.workspace) &&
    !issue &&
    workflowFollowup(t, flow);
  const writable = canReceiveDraft(c, connected);
  return (
    <section className="agent-monitor">
      <Dropdown
        label={t("planRevision")}
        value={r.revisionId}
        onChange={(id) => {
          const next = c.plans?.find(
            (v) => v.revision.revisionId === id,
          )?.revision;
          if (next === c.plans?.at(-1)?.revision) select(undefined);
          else if (next)
            select({ revisionId: next.revisionId, hash: next.hash });
        }}
        options={
          c.plans?.map(({ revision }) => ({
            value: revision.revisionId,
            label: `${revision.hash.slice(0, 8)} · ${revision.draft.summary}`,
          })) ?? []
        }
      />
      <WorkflowStatus t={t} issue={issue} phase={phase} />
      <p>{r.draft.summary}</p>
      <ResourceLink to={planAddress(r)} t={t}>
        {t("deskOpenPlan")}
      </ResourceLink>
      <small>
        {revisionSummary(
          view.review ? t(view.review.decision) : t("awaitingReview"),
          r.changes,
        )}
      </small>
      {question && final && draft && (
        <Disclosure className="workflow-followup" key={final.runId}>
          <DisclosureTitle>{t("followupPreview")}</DisclosureTitle>
          <pre tabIndex={0}>{question}</pre>
          <small>
            {t(
              !writable
                ? "followupUnavailable"
                : draft.occupied
                  ? "followupOccupied"
                  : "followupHint",
            )}
          </small>
          <Button
            type="button"
            disabled={!writable || draft.occupied}
            onClick={() => draft.fill(question)}
          >
            {t("followupFill")}
          </Button>
        </Disclosure>
      )}
      <AssignmentDiff t={t} revision={r} plans={c.plans ?? []} />
      {workflowStepsVisible(issue, phase) &&
        nodes.map(({ step, actual, last, attempts, blockedBy }) => (
          <Disclosure
            className="workflow-node"
            data-reading={JSON.stringify([r.revisionId, r.hash, step.stepId])}
            key={`${r.revisionId}:${step.stepId}`}
          >
            <DisclosureTitle>
              {step.dependsOn.length > 0 && `${step.dependsOn.join(" + ")} → `}
              <b>{stepName(step)}</b> ·{" "}
              {actual
                ? executionLabel(t, actual.state, actual.error)
                : last
                  ? executionLabel(
                      t,
                      attempts.at(-1)?.status ?? last.state,
                      last.detail,
                    )
                  : phase === "expected"
                    ? t("workflow_expected")
                    : blockedBy.length
                      ? t("workflowBlocked")
                      : t("instance_waiting")}
              {blockedBy.length > 0 && (
                <small>
                  {" "}
                  · {t("workflowCause")} {blockedBy.join(", ")}
                </small>
              )}
            </DisclosureTitle>
            <p>{step.description}</p>
            <p>
              {t("workflow_expected")} ·{" "}
              {executorName(r, step.executorProfileId)} ·{" "}
              {step.workspaceScope.join(", ") || "—"}
            </p>
            {step.expectedArtifacts.length > 0 && (
              <p>
                {t("planArtifacts")} ·{" "}
                <code>{step.expectedArtifacts.join(", ")}</code>
                <small>{t("planCreateBoundary")}</small>
              </p>
            )}
            <p>
              {t("planCriteria")} · {step.acceptanceCriteria.join(" · ")}
            </p>
            <AttemptEvidence
              t={t}
              attempts={attempts}
              step={step.stepId}
              open={open}
            />
            {adjust &&
              connected &&
              !c.invalidPlan &&
              !c.historyReadOnly &&
              phase !== "live" &&
              r.policy &&
              view === c.plans?.at(-1) && (
                <EditNode
                  t={t}
                  step={step}
                  revision={r}
                  adjust={adjust}
                  previous={c.executorReturn}
                />
              )}
          </Disclosure>
        ))}
      {final && (
        <Workflow
          t={t}
          graph={final}
          nodes={nodes}
          open={open}
          comparisonVerified={comparisonVerified}
          renderAttempts={(step) => (
            <AttemptEvidence
              t={t}
              step={step}
              open={open}
              compact
              attempts={
                nodes.find((n) => n.step.stepId === step)?.attempts ?? []
              }
            />
          )}
          inspect={inspect}
          sessionId={c.sessionId}
          assessment={assessment}
          assessmentAction={
            assessment && (
              <ReporterLink
                t={t}
                target={reporterTarget(c, view, assessment)}
                open={
                  sameProject(r.workspace, workspace)
                    ? ({ key }) => open(key)
                    : undefined
                }
              />
            )
          }
          assessmentMissing={assessmentMissing}
        />
      )}
      {nativeLog}
    </section>
  );
}
