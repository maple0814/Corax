import { MessageActions } from "../../components/MessageActions.js";
import { Button } from "@base-ui/react/button";
import { useState } from "react";
import type { Implementation } from "@corax/protocol";
import { ContextInspector } from "../workbench/ContextInspector.js";
import { InstanceTools } from "../workbench/NativeReportRecord.js";
import { instanceLabel, instanceStatus } from "../workbench/instance-label.js";
import { instanceTree } from "../workbench/instance-tree.js";
import {
  attemptFactLabel,
  dispatchEvidence,
  executionError,
} from "../workbench/workflow-attempts.js";
import { reportEvidence } from "../workbench/workflow-evidence.js";
import { artifactAttempts } from "../workbench/artifact-attempts.js";
import { DiagramCanvas } from "../workbench/DiagramCanvas.js";
import { useDiagramSelection } from "../workbench/use-diagram-selection.js";
import { ResourceLink } from "./Links.js";
import { useDesk, useTabPosition } from "./use-desk.js";
import { PlanDocument, type DocumentProps } from "./PlanDocument.js";
import {
  agentAddress,
  attemptAddress,
  diagramAddress,
  fileAddress,
  planAddress,
  resolveAgent,
  resolveAttempt,
  resolveDiagram,
  type Resource,
  type Snapshot,
  type Attempt,
  type Receipt,
  type Agent,
} from "./resources.js";

function AgentRecord({
  c,
  t,
  language,
  threshold,
  connected,
  address,
}: DocumentProps & { address: Agent & { kind: "agent" | "input" } }) {
  const item = resolveAgent(c, address);
  if (!item) return <p role="status">{t("instanceMissing")}</p>;
  const tree = instanceTree(c.instances ?? []);
  const parent = tree.parents.get(item.key);
  const contextOnly = address.kind === "input";
  return (
    <article className="desk-doc">
      <small>
        {t("deskReadOnly")} · {instanceStatus(t, item, connected)}
      </small>
      <h3>
        {instanceLabel(item, tree.detached.has(item.key), t, c.instances)}
      </h3>
      <code>
        {item.thread} {item.turn}
      </code>
      <time>
        {new Date(item.start).toLocaleString(language)}
        {item.end && ` → ${new Date(item.end).toLocaleString(language)}`}
      </time>
      {parent ? (
        <ResourceLink to={agentAddress(parent)} t={t}>
          {t("instanceViewParent")} · #{parent.firstSeq}
        </ResourceLink>
      ) : item.parent ? (
        <p>{t("instanceDetached")}</p>
      ) : null}
      {item.role === "child" && <p>{t("deskNoChat")}</p>}
      {item.activityLimited && <p role="status">{t("activityLimit")}</p>}
      {!contextOnly && item.result && (
        <>
          <strong>{t("agentResult")}</strong>
          <pre>{item.result}</pre>
          <MessageActions text={item.result} t={t} copyable />
        </>
      )}
      {item.output && !contextOnly && (
        <>
          <strong>{t("deskOutput")}</strong>
          <pre>{item.output}</pre>
          {item.end && item.role !== "main" && (
            <MessageActions text={item.output} t={t} copyable />
          )}
        </>
      )}
      <ResourceLink
        to={agentAddress(item, contextOnly ? "agent" : "input")}
        t={t}
      />
      {item.fact?.state !== "started" && (
        <ResourceLink to={attemptAddress(item.fact)} t={t} />
      )}
      {item.files?.map((f) => (
        <ResourceLink key={f.index} to={fileAddress(f)} t={t} />
      ))}
      <ContextInspector {...{ item, t, language, threshold, connected }} />
      <InstanceTools
        conversation={c}
        {...{ item, t, language, connected, contextOnly }}
      />
    </article>
  );
}
function AttemptRecord({
  c,
  t,
  workspace,
  address,
}: DocumentProps & { address: Attempt | Receipt }) {
  const match = resolveAttempt(c, workspace, address);
  const file = "file" in address ? address : undefined;
  const facts = match?.at.facts.filter(
    (f) =>
      !file ||
      (f.index === file.index &&
        f.file === file.file &&
        f.state === file.state &&
        f.sha256 === file.sha256),
  );
  if (!match || !facts?.length) return <p role="status">{t("deskLost")}</p>;
  const { node, at, item } = match;
  const { runId, revisionId, hash } = address;
  const snapshots = file
    ? c.implementations?.flatMap((report) => {
        if (report.source !== "workflow" || report.basis !== runId) return [];
        const record = reportEvidence(c, report);
        if (!record) return [];
        const i = report.files.findIndex(
          (f) => f.path === file.file && f.digest === file.sha256,
        );
        if (
          i < 0 ||
          !artifactAttempts(record, report.files[i]).some(
            (a) =>
              a.index === file.index &&
              a.attempt.number === file.attempt &&
              a.step.stepId === file.stepId,
          )
        )
          return [];
        const link = diagramAddress(
          report,
          report.actions.findIndex((a) => a.file === i),
        );
        return link && resolveDiagram(c, workspace, link) ? [link] : [];
      })
    : undefined;
  return (
    <article className="desk-doc">
      <small>
        {t(file ? "deskReceipt" : "deskAttempt")} · {t("deskReadOnly")}
      </small>
      <h3>{file?.file ?? node.step.title}</h3>
      <code>
        {runId} · {address.stepId} ·{" "}
        {t("workflowAttempt").replace("{number}", String(at.number))}
      </code>
      <ResourceLink t={t} to={planAddress(address)} />
      <ResourceLink t={t} to={{ kind: "run", runId, revisionId, hash }} />
      {file && <ResourceLink t={t} to={attemptAddress(facts[0])} />}
      {item ? (
        <>
          <ResourceLink to={agentAddress(item)} t={t} />
          <ResourceLink to={agentAddress(item, "input")} t={t} />
          {item.end && (
            <small>
              {t("deskDuration")} ·{" "}
              {Math.max(0, Date.parse(item.end) - Date.parse(item.start))} ms
            </small>
          )}
        </>
      ) : (
        <small>
          {dispatchEvidence(t, at.facts)}
          {at.target === "unavailable" && ` · ${t("workflowUnavailable")}`}
        </small>
      )}
      {facts.map((f) => (
        <div className="desk-fact" key={f.index}>
          <strong>
            #{f.index} · {attemptFactLabel(t, f)}
          </strong>
          <small>
            {f.harness} · {f.model}
          </small>
          {f.state === "failed" && (
            <p role="status">{executionError(t, f.state, f.detail)}</p>
          )}
          {f.state === "succeeded" && f.detail && <pre>{f.detail}</pre>}
          {f.inputs?.map((input) => (
            <code key={input.file}>
              {input.file} · {input.bytes} B · {input.sha256}
            </code>
          ))}
          {f.file && (
            <code>
              {f.file} · {f.sha256}
            </code>
          )}
          {!file && <ResourceLink t={t} to={fileAddress(f)} />}
        </div>
      ))}
      {file &&
        (!snapshots?.length ? (
          <small>{t("diagramFileUnavailable")}</small>
        ) : (
          snapshots.map((r) => <ResourceLink key={r.id} t={t} to={r} />)
        ))}
    </article>
  );
}
function SnapshotDoc({
  c,
  t,
  report,
  address,
}: DocumentProps & { report: Implementation; address: Snapshot }) {
  const desk = useDesk();
  const [view, setView] = useState<"sequence" | "flow">(
    desk?.current?.position?.diagram?.view ?? "flow",
  );
  useTabPosition({
    diagram: {
      id: report.id,
      createdAt: report.createdAt,
      basis: report.basis,
      node: address.node,
      view,
    },
  });
  const selected = useDiagramSelection(report, t, address);
  const node = report.actions[address.node],
    file = report.files[node.file];
  const record = reportEvidence(c, report);
  return (
    <article className="desk-doc agent-monitor implementation-panel">
      <strong>
        {t("panelDiagram")} · {report.id}
      </strong>
      <code>
        {file.path}:{node.line} · {file.digest}
      </code>
      <small>{t("diagramStatic")}</small>
      <div className="attempt-actions">
        {(["flow", "sequence"] as const).map((v) => (
          <Button
            type="button"
            key={v}
            aria-pressed={view === v}
            onClick={() => setView(v)}
          >
            {t(v === "flow" ? "diagramFlow" : "diagramSequence")}
          </Button>
        ))}
      </div>
      <DiagramCanvas
        report={report}
        t={t}
        view={view}
        selection={{
          ...selected,
          node: selected.matches.some((m) => m.i === address.node)
            ? address.node
            : undefined,
          select(i) {
            selected.select(i);
            const to = diagramAddress(report, i);
            if (to) desk?.navigate(to);
          },
        }}
      />
      {record &&
        artifactAttempts(record, file).map(({ index, attempt }) => (
          <ResourceLink
            key={index}
            t={t}
            to={fileAddress(attempt.facts.find((f) => f.index === index))}
          />
        ))}
    </article>
  );
}
export function RecordView({
  address,
  ...props
}: DocumentProps & { address: Exclude<Resource, { kind: "panel" }> }) {
  switch (address.kind) {
    case "agent":
    case "input":
      return <AgentRecord {...props} address={address} />;
    case "plan":
    case "run":
      return <PlanDocument {...props} address={address} />;
    case "file":
    case "attempt":
      return <AttemptRecord {...props} address={address} />;
    case "diagram": {
      const report = resolveDiagram(props.c, props.workspace, address);
      return report ? (
        <SnapshotDoc {...props} report={report} address={address} />
      ) : (
        <p role="status">{props.t("deskLost")}</p>
      );
    }
  }
}
