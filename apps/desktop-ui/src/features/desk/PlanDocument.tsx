import { WorktreeBaseline } from "../plan/WorktreeBaseline.js";
import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { PanelEmpty } from "../../components/PanelEmpty.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { LocalizedView } from "../../app/workbench.js";
import { AssignmentDiff } from "../workbench/WorkflowRevision.js";
import { stepName } from "../workbench/workflow-assignments.js";
import { executorName, plannerName } from "../workbench/plan-identity.js";
import { executionLabel } from "../workbench/workflow-attempts.js";
import { ResourceLink } from "./Links.js";
import {
  attemptAddress,
  planAddress,
  resolvePlan,
  type Revision,
} from "./resources.js";

export type DocumentProps = LocalizedView & {
  c: ConversationUiState;
  workspace?: string;
  connected: boolean;
  threshold: number;
};
export function Plans({ c, t, language }: DocumentProps) {
  return (
    <div className="desk-doc">
      <h3>{t("deskHistory")}</h3>
      {!c.plans?.length && (
        <PanelEmpty icon="compose">{t("deskEmptyPlan")}</PanelEmpty>
      )}
      {c.plans
        ?.slice()
        .reverse()
        .map(({ revision: r, review }) => (
          <ResourceLink key={r.revisionId} t={t} to={planAddress(r)}>
            <strong>{r.draft.summary}</strong>
            <small>
              {r.hash.slice(0, 8)} ·{" "}
              {review ? t(review.decision) : t("awaitingReview")} ·{" "}
              {new Date(r.createdAt).toLocaleDateString(language)}
            </small>
          </ResourceLink>
        ))}
    </div>
  );
}
export function PlanDocument({
  c,
  t,
  workspace,
  language,
  address,
}: DocumentProps & { address: Revision & { runId?: string } }) {
  const plan = resolvePlan(c, workspace, address);
  if (!plan || (address.runId && address.runId !== plan.runId))
    return <p role="status">{t("deskLost")}</p>;
  const {
    view: { revision: r, review },
    flow,
    runId,
    invalid,
  } = plan;
  const parent = c.plans?.filter(
    (v) =>
      v.revision.revisionId === r.parentId &&
      v.revision.sessionId === c.sessionId &&
      v.revision.workspace === r.workspace,
  );
  const running = !!address.runId;
  return (
    <article className="desk-doc">
      <small>
        {t(running ? "deskRunEvidence" : "deskPlan")} · {t("deskReadOnly")}
      </small>
      <h3>{r.draft.summary}</h3>
      <WorktreeBaseline t={t} revision={r} />
      <p>
        {review ? t(review.decision) : t("awaitingReview")} · {plannerName(r)} ·{" "}
        {new Date(r.createdAt).toLocaleString(language)}
      </p>
      <Disclosure data-reading="revision">
        <DisclosureTitle>
          {t("planRevision")} · {r.hash.slice(0, 12)}
        </DisclosureTitle>
        <code>
          {r.revisionId}
          <br />
          {r.hash}
        </code>
        {r.executors?.map((x) => (
          <p key={x.id}>{executorName(r, x.id, true)}</p>
        ))}
      </Disclosure>
      {r.parentId && (
        <>
          <small>
            {t("deskParent")} · {r.parentId}
          </small>
          {parent?.length === 1 ? (
            <>
              <ResourceLink t={t} to={planAddress(parent[0].revision)} />
              <AssignmentDiff revision={r} plans={parent} t={t} />
            </>
          ) : (
            <p>{t("workflowParentMissing")}</p>
          )}
        </>
      )}
      {!!r.changes.length && (
        <p>
          {t("planChanges")} · {r.changes.join(" · ")}
        </p>
      )}
      {!!r.draft.risks.length && (
        <p>
          {t("planRisks")} · {r.draft.risks.join(" · ")}
        </p>
      )}
      {review ? (
        <Disclosure data-reading="review">
          <DisclosureTitle>
            {t("deskReview")} · {t(review.decision)}
          </DisclosureTitle>
          <p>
            {t(review.actor === "local_user" ? "reviewedBy" : "policy_auto")} ·{" "}
            {new Date(review.at).toLocaleString(language)}
          </p>
          {review.decision === "approved" && (
            <code>
              {t("deskBinding")} · {review.bindings}
            </code>
          )}
        </Disclosure>
      ) : (
        <small>{t("deskApprovalOnly")}</small>
      )}
      {invalid ? (
        <p role="alert">{t("workflow_incomplete")}</p>
      ) : runId ? (
        <>
          <p>
            {t("deskRun")} · {runId} ·{" "}
            {flow.final ? t(`run_${flow.final.status}`) : t("workflow_live")}
          </p>
          <ResourceLink
            t={t}
            to={
              running
                ? planAddress(r)
                : { kind: "run", runId, revisionId: r.revisionId, hash: r.hash }
            }
          />
        </>
      ) : (
        <small>{t("deskNoRun")}</small>
      )}
      {flow.nodes.map(({ step, attempts, actual }, i) => (
        <Disclosure
          key={step.stepId}
          data-reading={step.stepId}
          open={running || i === 0}
        >
          <DisclosureTitle>
            {i + 1}. {stepName(step)}{" "}
            {actual &&
              !invalid &&
              ` · ${executionLabel(t, actual.state, actual.error)}`}
          </DisclosureTitle>
          <p>{step.description}</p>
          <small>
            {executorName(r, step.executorProfileId)} ·{" "}
            {step.allowedCapabilities
              .map((a) => t(a === "create" ? "createFiles" : "readOnly"))
              .join(" + ")}
          </small>
          {(
            [
              ["planRequires", step.dependsOn],
              ["planScope", step.workspaceScope],
              ["planArtifacts", step.expectedArtifacts],
              ["planCriteria", step.acceptanceCriteria],
            ] as const
          ).map(
            ([key, items]) =>
              items.length > 0 && (
                <p key={key}>
                  {t(key)} · {items.join(" · ")}
                </p>
              ),
          )}
          {!invalid &&
            attempts.map((at) => (
              <ResourceLink
                key={at.number}
                t={t}
                to={attemptAddress(at.facts[0])}
              >
                {t("workflowAttempt").replace("{number}", String(at.number))} ·{" "}
                {executionLabel(t, at.status, at.facts.at(-1)?.detail)} · #
                {at.evidence}
              </ResourceLink>
            ))}
        </Disclosure>
      ))}
    </article>
  );
}
