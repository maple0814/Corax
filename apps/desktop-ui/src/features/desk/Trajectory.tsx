import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { PanelEmpty } from "../../components/PanelEmpty.js";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { useState } from "react";
import { approvalLabel } from "../workbench/approval-projection.js";
import { ActivityEntry } from "../activity/ActivityEntry.js";
import { nativeFlow } from "../workbench/native-flow.js";
import { instanceLabel, instanceStatus } from "../workbench/instance-label.js";
import { executionLabel } from "../workbench/workflow-attempts.js";
import { ResourceLink } from "./Links.js";
import {
  agentAddress,
  attemptAddress,
  fileAddress,
  planAddress,
  resolvePlan,
} from "./resources.js";
import type { DocumentProps } from "./PlanDocument.js";
import { useDesk, useTabPosition } from "./use-desk.js";

export function Trajectory({
  c,
  t,
  language,
  workspace,
  connected,
}: DocumentProps) {
  const saved = useDesk()?.current?.position?.trail;
  const [query, search] = useState(saved?.query ?? "");
  const [limit, more] = useState(saved?.limit ?? 12);
  useTabPosition({ trail: { query, limit } });
  const term = query.trim().toLocaleLowerCase(language);
  const { runs, detached } = nativeFlow(c, connected);
  const native = runs.map(({ main, steps }) => ({
    id: main.key,
    seq: main.firstSeq ?? 0,
    text: [
      main.turn,
      main.model,
      ...steps.map((s) =>
        s.kind === "child" ? s.instance.model : s.activity.execution?.itemId,
      ),
    ].join(" "),
    content: (
      <>
        <DisclosureTitle>
          {t("deskTurn")} #{main.nativeReceipt.start} · {main.model} ·{" "}
          {instanceStatus(t, main, connected)}
        </DisclosureTitle>
        <ResourceLink to={agentAddress(main)} t={t} />
        <ResourceLink to={agentAddress(main, "input")} t={t} />
        {main.activityLimited && <p role="status">{t("activityLimit")}</p>}
        {steps.map((s) => (
          <div className="desk-fact" key={s.seq}>
            <small>#{s.seq}</small>
            {s.kind === "child" ? (
              <ResourceLink to={agentAddress(s.instance)} t={t}>
                {t("instance_child")} · {s.instance.model} ·{" "}
                {instanceStatus(t, s.instance, connected)}
              </ResourceLink>
            ) : (
              <ActivityEntry t={t} language={language} activity={s.activity} />
            )}
          </div>
        ))}
        {c.approvals
          .filter((a) => !!a.turnId && a.turnId === main.turn)
          .map((a) => (
            <p key={a.approvalId}>
              {t("deskApproval")} · {a.itemId} · {t(approvalLabel(a))}
            </p>
          ))}
      </>
    ),
  }));
  const plans = (c.plans ?? [])
    .slice()
    .reverse()
    .map(({ revision: r }) => {
      const p = resolvePlan(c, workspace, r);
      const id = p?.runId;
      const seq = Math.max(
        0,
        ...(c.instances ?? [])
          .filter((x) => id && x.fact?.runId === id)
          .map((x) => x.firstSeq ?? 0),
      );
      return {
        id: `plan:${r.revisionId}`,
        seq,
        text: [
          r.draft.summary,
          id,
          ...r.draft.steps.map((x) => `${x.title} ${x.stepId}`),
          ...(p?.evidence.facts.map(
            (f) => `${f.model ?? ""} ${f.file ?? ""}`,
          ) ?? []),
        ].join(" "),
        content: (
          <>
            <DisclosureTitle>
              {r.draft.summary} ·{" "}
              {p && !p.invalid
                ? t(`workflow_${p.flow.phase}`)
                : t("workflow_incomplete")}
            </DisclosureTitle>
            <ResourceLink t={t} to={planAddress(r)} />
            {p && !p.invalid && id && (
              <>
                <ResourceLink
                  t={t}
                  to={{
                    kind: "run",
                    runId: id,
                    revisionId: r.revisionId,
                    hash: r.hash,
                  }}
                />
                {p.flow.nodes.map(({ step, attempts, actual }) => (
                  <Disclosure
                    key={step.stepId}
                    data-reading={JSON.stringify([id, step.stepId])}
                    open={!!term}
                  >
                    <DisclosureTitle>
                      {step.stepId} · {step.title}{" "}
                      {actual &&
                        `· ${executionLabel(t, actual.state, actual.error)} · ${actual.ms} ms`}
                    </DisclosureTitle>
                    {attempts.map((at) => (
                      <div className="desk-fact" key={at.number}>
                        <ResourceLink to={attemptAddress(at.facts[0])} t={t}>
                          {t("workflowAttempt").replace(
                            "{number}",
                            String(at.number),
                          )}{" "}
                          ·{" "}
                          {executionLabel(
                            t,
                            at.status,
                            at.facts.at(-1)?.detail,
                          )}{" "}
                          · #{at.evidence}
                        </ResourceLink>
                        {at.facts.map((f) => (
                          <ResourceLink
                            key={f.index}
                            to={fileAddress(f)}
                            t={t}
                          />
                        ))}
                      </div>
                    ))}
                  </Disclosure>
                ))}{" "}
              </>
            )}
          </>
        ),
      };
    });
  const detachedKeys = new Set(detached.map((x) => x.key));
  const turns = new Set(runs.map(({ main }) => main.turn));
  const additional = (c.instances ?? []).filter(
    (x) =>
      x.role === "reporter" ||
      (x.role === "main" && x.api) ||
      detachedKeys.has(x.key),
  );
  const rows = [
    ...native,
    ...plans,
    ...additional.map((x) => ({
      id: x.key,
      seq: x.firstSeq ?? 0,
      text: `${x.turn ?? ""} ${x.model ?? ""} ${x.connectionId ?? ""}`,
      content: (
        <>
          <DisclosureTitle>
            {instanceLabel(x, detachedKeys.has(x.key), t, c.instances)} ·{" "}
            {instanceStatus(t, x, connected)}
          </DisclosureTitle>
          <ResourceLink t={t} to={agentAddress(x)} />
          <ResourceLink t={t} to={agentAddress(x, "input")} />
        </>
      ),
    })),
  ]
    .filter((x) => x.text.toLocaleLowerCase(language).includes(term))
    .sort((a, b) => b.seq - a.seq);
  return (
    <div className="desk-doc desk-trail">
      <Input
        type="search"
        placeholder={t("deskTrailSearch")}
        aria-label={t("deskTrailSearch")}
        value={query}
        onChange={(e) => {
          search(e.target.value);
          more(12);
        }}
      />
      <small>{t("deskTrackScope")}</small>
      {c.approvals
        .filter((a) => !a.turnId || !turns.has(a.turnId))
        .map((a) => (
          <p key={a.approvalId}>
            {t("deskApproval")} · {a.itemId} · {t(approvalLabel(a))}
          </p>
        ))}
      {!!c.runGaps?.length && <p role="alert">{t("workflow_incomplete")}</p>}
      {!rows.length && (
        <PanelEmpty icon={term ? "search" : "clock"}>
          {t(term ? "deskNoMatch" : "deskEmptyTrail")}
        </PanelEmpty>
      )}
      {rows.slice(0, limit).map((row, i) => (
        <Disclosure key={row.id} data-reading={row.id} open={i === 0 || !!term}>
          {row.content}
        </Disclosure>
      ))}
      {rows.length > limit && (
        <Button
          type="button"
          className="desk-link"
          onClick={() => more(limit + 12)}
        >
          {t("deskLoad")}
        </Button>
      )}
    </div>
  );
}
