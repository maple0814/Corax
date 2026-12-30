import { Disclosure, DisclosureTitle } from "../../components/ui/Disclosure.js";
import { Button } from "@base-ui/react/button";
import { PanelEmpty } from "../../components/PanelEmpty.js";
import { DiagramGeneration } from "./DiagramGeneration.js";
import { Dropdown } from "../../components/ui/Dropdown.js";
import { ResourceLink } from "../desk/Links.js";
import { diagramAddress } from "../desk/resources.js";
import { useDesk, useTabPosition } from "../desk/use-desk.js";
import { useReturnFocus, type DiagramOrigin } from "./use-diagram-return.js";
import { sameProject } from "../../runner/workspace.js";
import { AttemptEvidence } from "./AttemptEvidence.js";
import { useRef, useState } from "react";
import {
  type DiagramSnapshot,
  type CoraxCommandResult,
  type DiagramCommand,
  type DiagramView,
  type Implementation,
} from "@corax/protocol";
import type { LocalizedView } from "../../app/workbench.js";
import { ReportTests } from "./ReportTests.js";
import { NativeReportRecord } from "./NativeReportRecord.js";
import { ReporterLink } from "./ReporterLink.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { DiagramNodeDetails } from "./DiagramNodeDetails.js";
import { diagramLabel, useDiagramSelection } from "./use-diagram-selection.js";
import {
  useDiagramActions,
  type DiagramActions,
} from "./use-diagram-actions.js";
import { DiagramCanvas } from "./DiagramCanvas.js";
import { Workflow } from "../plan/Workflow.js";
import { changes } from "./diagram-changes.js";
import { reportEvidence } from "./workflow-evidence.js";
import type { FollowupDraft } from "./followup-draft.js";
import { resultUnconfirmed } from "./workflow-attempts.js";
import { DiagramExports, useDiagramExports } from "./DiagramExports.js";
import "./diagram.css";
export type DiagramApi = (
  command: DiagramCommand,
) => Promise<CoraxCommandResult>;
type Props = LocalizedView & {
  conversation: ConversationUiState;
  api?: DiagramApi;
  draft?: FollowupDraft;
  busy: boolean;
  workspace?: string;
  open?: (key: string, from: DiagramOrigin) => void;
  origin?: DiagramOrigin;
};
function originLabel(t: LocalizedView["t"], version: Implementation) {
  return t(
    version.source === "workflow"
      ? "diagramWorkflowOrigin"
      : "diagramNativeOrigin",
  );
}
function Report({
  t,
  language,
  conversation: c,
  api,
  draft,
  workspace,
  open,
  origin,
  report: r,
  before,
  exports,
  actions,
}: Props & {
  report: Implementation;
  before?: Implementation;
  exports: ReturnType<typeof useDiagramExports>;
  actions: DiagramActions;
}) {
  const [view, setView] = useState<DiagramView>(
    origin?.view ??
      (r.actions.some((a) => a.kind === "await") ? "sequence" : "flow"),
  );
  const selection = useDiagramSelection(r, t, origin);
  useTabPosition({
    diagram: {
      id: r.id,
      createdAt: r.createdAt,
      basis: r.basis,
      view,
      node: selection.node,
    },
  });
  const { id } = r;
  const evidence = reportEvidence(c, r);
  const record =
    evidence && (!workspace || sameProject(workspace, evidence.workspace))
      ? evidence
      : undefined;
  const locate =
    workspace && c.threadId && open
      ? (key: string, from?: Pick<DiagramOrigin, "attemptKey" | "reporter">) =>
          open(key, {
            report: r,
            view,
            node: selection.node,
            ...from,
          })
      : undefined;
  const unconfirmed = record?.graph.nodes.filter((node) =>
    resultUnconfirmed(node.state, node.error),
  );
  const incomplete = r.source === "workflow" && !record;
  return (
    <>
      <strong>
        {t(incomplete ? "evidence_incomplete" : `instance_${r.status}`)} ·{" "}
        {r.basis}
      </strong>
      {record && <p>{record.summary}</p>}
      {unconfirmed && unconfirmed.length > 0 && (
        <div className="unconfirmed-results" role="status">
          <strong>{t("instance_unknown")}</strong>
          {unconfirmed.map((node) => (
            <p key={node.stepId}>
              {node.stepId} · {node.title} · #{node.evidence}
            </p>
          ))}
          <small>{t("executorUnconfirmed")}</small>
        </div>
      )}
      {incomplete && <p role="alert">{t("diagramRecordMissing")}</p>}
      {!incomplete && (
        <p>
          {t("diagramChanges")} {r.changes} ·{" "}
          {record
            ? `${t("diagramRetry")} ${r.retries}`
            : t("diagramRetryUnknown")}{" "}
          · {t(r.tests === "unknown" ? "diagramTest" : "diagramTestReceipt")}
        </p>
      )}
      {r.source === "native" && r.files.length > 0 && (
        <small>{t("diagramSnapshotScope")}</small>
      )}
      <ReportTests conversation={c} report={r} t={t} />
      {record?.assessmentMissing && (
        <p role="status">{t("assessmentMissing")}</p>
      )}
      {record?.assessment && (
        <>
          <p>
            {t("diagramModel")} · {record.assessment.model} ·{" "}
            {record.assessment.summary ?? t("assessment_unavailable")}
          </p>
          <ReporterLink
            t={t}
            target={record.reporter}
            origin={origin?.reporter}
            open={
              locate
                ? (reporter) => locate(reporter.key, { reporter })
                : undefined
            }
          />
        </>
      )}
      <Disclosure data-reading={`record:${id}`}>
        <DisclosureTitle>{t("diagramRecord")}</DisclosureTitle>
        {record ? (
          <Workflow
            t={t}
            graph={record.graph}
            nodes={record.nodes}
            renderAttempts={
              locate
                ? (step) => (
                    <AttemptEvidence
                      t={t}
                      step={step}
                      open={(key) => locate(key, { attemptKey: key })}
                      returnKey={origin?.attemptKey}
                      compact
                      attempts={
                        record.nodes.find((n) => n.step.stepId === step)
                          ?.attempts ?? []
                      }
                    />
                  )
                : undefined
            }
            assessment={record.assessment}
            comparisonVerified={record.comparisonVerified}
          />
        ) : r.source === "native" ? (
          <NativeReportRecord
            t={t}
            language={language}
            conversation={c}
            turnId={r.basis}
            open={
              locate ? (key) => locate(key, { attemptKey: key }) : undefined
            }
            returnKey={origin?.attemptKey}
          />
        ) : null}
        {r.files.map((f) => (
          <p key={f.path}>
            {f.path} · {f.digest}
          </p>
        ))}
      </Disclosure>
      {before && (
        <Disclosure data-reading={`compare:${id}`}>
          <DisclosureTitle>{t("diagramCompare")}</DisclosureTitle>
          <div className="diagram-origins">
            <small>
              − {originLabel(t, before)} · <bdi>{before.basis}</bdi>
            </small>
            <small>
              + {originLabel(t, r)} · <bdi>{r.basis}</bdi>
            </small>
          </div>
          <small>{t("diagramCompareScope")}</small>
          <pre>{changes(before, r, t) || t("diagramNoChanges")}</pre>
        </Disclosure>
      )}
      {r.gaps.map((g) => (
        <small key={g}>{t(g)}</small>
      ))}
      {r.actions.length > 0 && (
        <>
          <small>{t("diagramStatic")}</small>
          <div className="attempt-actions">
            {(["sequence", "flow"] as const).map((v) => (
              <Button
                key={v}
                aria-pressed={view === v}
                onClick={() => setView(v)}
              >
                {t(v === "sequence" ? "diagramSequence" : "diagramFlow")}
              </Button>
            ))}
          </div>
          <DiagramCanvas t={t} report={r} view={view} selection={selection} />
          {selection.node !== undefined && (
            <ResourceLink t={t} to={diagramAddress(r, selection.node)}>
              {t("deskOpenGraph")}
            </ResourceLink>
          )}
          {actions.failures
            .filter((f) => f.id === id && r.actions[f.node])
            .map((f) => (
              <div role="alert" key={f.node}>
                <strong>
                  {t("diagramFeedbackUnknown")} · {diagramLabel(r, f.node, t)}
                </strong>
                {f.stale && <p>{t("source_stale")}</p>}
                <Button type="button" onClick={() => actions.dismiss(f)}>
                  {t("diagramDismiss")}
                </Button>
              </div>
            ))}
          {selection.node !== undefined ? (
            <DiagramNodeDetails
              key={JSON.stringify([
                selection.node,
                before?.id,
                !!api,
                c.lastCloseEvent,
              ])}
              previous={before}
              t={t}
              conversation={c}
              actions={actions}
              connected={!!api}
              draft={draft}
              report={r}
              node={selection.node}
              incomplete={incomplete}
              record={record}
              open={locate}
            />
          ) : (
            selection.matches.length > 0 && (
              <small role="status">{t("diagramChooseNode")}</small>
            )
          )}
          <DiagramExports
            t={t}
            view={view}
            report={r}
            exports={exports}
            disabled={!api || actions.pending}
          />
        </>
      )}
    </>
  );
}
export function ImplementationPanel(props: Props) {
  const { t, conversation: c, api, busy } = props;
  const desk = useDesk();
  const saved = desk?.current?.position?.diagram;
  const root = useReturnFocus(props.origin);
  const [selected, choose] = useState<
      (DiagramSnapshot & { pinnedNative?: true }) | undefined
    >(props.origin?.report ?? saved),
    [pending, lock] = useState(false);
  // A → B → A is still a new choice while generation is in flight.
  const versionChoice = useRef(0);
  function chooseVersion(report?: Implementation) {
    versionChoice.current++;
    choose(report);
  }
  const { sessionId, implementations: versions = [] } = c;
  const actions = useDiagramActions(api, sessionId);
  // The standalone live inspector follows the latest report. A bookmarked
  // workbench tab must never silently switch to a different snapshot.
  const candidate =
    !selected ||
    (!desk &&
      !selected.pinnedNative &&
      !versions.some((v) => v.id === selected.id))
      ? versions.at(-1)
      : selected;
  const matches = versions.filter((v) => v.id === candidate?.id);
  const current =
    matches.length === 1 &&
    matches[0].sessionId === sessionId &&
    (!selected?.pinnedNative || matches[0].source === "native") &&
    matches[0].createdAt === candidate?.createdAt &&
    matches[0].basis === candidate.basis
      ? matches[0]
      : undefined;
  const origin =
    current && props.origin?.report === current
      ? props.origin
      : current &&
          saved &&
          current.id === saved.id &&
          current.basis === saved.basis &&
          current.createdAt === saved.createdAt
        ? { report: current, node: saved.node, view: saved.view }
        : undefined;
  const exports = useDiagramExports(api, sessionId);
  return (
    <section ref={root} className="agent-monitor implementation-panel">
      <DiagramGeneration
        conversation={c}
        t={t}
        api={api}
        disabled={busy || actions.pending}
        pending={pending}
        lock={lock}
        onRequest={() => {
          const choiceAtRequest = versionChoice.current;
          return (snapshot) => {
            if (choiceAtRequest === versionChoice.current)
              choose(
                snapshot ? { ...snapshot, pinnedNative: true } : undefined,
              );
          };
        }}
      />
      {selected && !current && (
        <>
          <p role="status">
            {t(selected.pinnedNative ? "diagramSnapshotMissing" : "deskLost")}
          </p>
          <Button type="button" onClick={() => chooseVersion()}>
            {t("deskLatest")}
          </Button>
        </>
      )}
      {!selected &&
        !current &&
        (candidate ? (
          <small>{t("deskLost")}</small>
        ) : (
          <PanelEmpty icon="diagram">{t("deskNoReports")}</PanelEmpty>
        ))}
      {versions.length > 0 && (
        <Dropdown
          value={current?.id ?? ""}
          className="diagram-version"
          label={t("diagramVersion")}
          onChange={(id) => chooseVersion(versions.find((v) => v.id === id))}
          options={[
            ...(!current
              ? [{ value: "", label: t("diagramVersion"), disabled: true }]
              : []),
            ...versions.map((v) => ({
              value: v.id,
              label: `${originLabel(t, v)} · ${v.createdAt} · ${v.id.slice(0, 12)} · ${v.files[0]?.digest.slice(0, 8) ?? "—"}`,
            })),
          ]}
        />
      )}
      {current && (
        <Report
          key={current.id}
          {...props}
          draft={
            !busy &&
            !pending &&
            props.workspace &&
            props.draft &&
            sameProject(props.draft.workspace, props.workspace)
              ? props.draft
              : undefined
          }
          origin={origin}
          report={current}
          actions={actions}
          exports={exports}
          before={versions[versions.indexOf(current) - 1]}
        />
      )}
    </section>
  );
}
