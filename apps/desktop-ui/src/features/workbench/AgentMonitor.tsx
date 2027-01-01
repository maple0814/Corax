import { ResourceBoard, type ResourceApi } from "./ResourceBoard.js";
import { WorktreeBaseline } from "../plan/WorktreeBaseline.js";
import { RunBoard } from "./RunBoard.js";
import { MessageActions } from "../../components/MessageActions.js";
import { AttemptSteering, type SendSteering } from "./AttemptSteering.js";
import { CheckboxControl } from "../../components/ui/CheckboxControl.js";
import { Button } from "@base-ui/react/button";
import { PanelEmpty } from "../../components/PanelEmpty.js";
import { Dropdown } from "../../components/ui/Dropdown.js";
import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ResourceLink } from "../desk/Links.js";
import { agentAddress, attemptAddress } from "../desk/resources.js";
import type { AttemptCommand } from "@corax/protocol";
import {
  contextAlert,
  instanceTree,
  monitorRows,
  visibleWindow,
} from "./instance-tree.js";
import { PreferencesContext } from "../preferences/runtime.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { LocalizedView } from "../../app/workbench.js";
import { ContextInspector } from "./ContextInspector.js";
import { InstanceFiles } from "./InstanceFiles.js";
import type { FilePosition } from "./instance-diagram.js";
import { InstanceTools } from "./NativeReportRecord.js";
import type { Instance } from "./agent-projection.js";
import { instanceLabel, instanceStatus } from "./instance-label.js";
import { instanceLimit } from "./instance-retention.js";
import { canClarify, controllableStep, runPlan } from "./run-controls.js";
import { executionError, lateBindingEvidence } from "./workflow-attempts.js";
import { AgentIdentityBadge } from "../../components/AgentIdentityBadge.js";
import { identityForInstance } from "../providers/agent-identity.js";
export type MonitorApi = {
  resources?: ResourceApi;
  projects?: import("../../app/ProjectHost.js").ProjectNavigation;
  connected: boolean;
  replaying?: boolean;
  threshold: number;
  steer?: SendSteering;
  intervene: (cmd: AttemptCommand) => Promise<boolean>;
};
export function AgentMonitor({
  conversation: c,
  workspace,
  openDiagram,
  api,
  t,
  language,
  selected,
  reveal = false,
  select,
  contextOnly,
  providers,
}: LocalizedView & {
  conversation: ConversationUiState;
  workspace?: string;
  openDiagram?: (position: FilePosition) => void;
  api: MonitorApi;
  selected?: string;
  reveal?: boolean;
  select: (key: string, reveal?: boolean) => void;
  contextOnly: boolean;
  providers?: import("@corax/protocol").ProviderSettings;
}) {
  const {
    general: { showEndedAgents, showNativeChildren },
  } = useContext(PreferencesContext);
  const [now, setNow] = useState(Date.now),
    [hide, setHide] = useState(!showEndedAgents),
    [hideChildren, setHideChildren] = useState(!showNativeChildren);
  useLayoutEffect(() => setHide(!showEndedAgents), [showEndedAgents]);
  useLayoutEffect(
    () => setHideChildren(!showNativeChildren),
    [showNativeChildren],
  );
  const [view, changeView] = useState({ all: false, filter: "all" });
  const filtered =
    !contextOnly && !!api.projects && (view.all || view.filter !== "all");
  const list = c.instances ?? [];
  const running = list.some((x) => !x.end);
  useEffect(() => {
    if (!running || !api.connected) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [running, api.connected]);
  const tree = instanceTree(list);
  const {
    rows: sorted,
    item: current,
    hidden,
    missing,
  } = monitorRows(
    tree.order,
    selected,
    !contextOnly && !filtered && hide,
    !contextOnly && !filtered && hideChildren,
    reveal,
  );
  const item = filtered && !selected ? undefined : current;
  const parent = item && tree.parents.get(item.key);
  const chooseInstance = (key: string) => {
    if (key !== selected) select(key);
  };
  const detail = useRef<HTMLElement>(null);
  const [focusTarget, setFocusTarget] = useState<Instance>();
  useLayoutEffect(() => {
    if (!focusTarget) return;
    setFocusTarget(undefined);
    if (
      focusTarget.key !== item?.key ||
      focusTarget.firstSeq !== item.firstSeq ||
      focusTarget.thread !== item.thread ||
      focusTarget.turn !== item.turn
    )
      return;
    const input = detail.current?.querySelector<HTMLInputElement>(
      ".attempt-steering input",
    );
    input?.focus({ preventScroll: true });
    input?.scrollIntoView({ block: "center" });
  }, [focusTarget, item]);
  const locating = useRef<Instance | undefined>(undefined);
  useLayoutEffect(() => {
    const target = locating.current;
    locating.current = undefined;
    if (target && target.key === item?.key && target.firstSeq === item.firstSeq)
      detail.current?.focus();
  }, [item]);
  const label = (x: Instance) =>
    instanceLabel(x, tree.detached.has(x.key), t, list);
  const identity = item
    ? identityForInstance(item, providers, {
        codex: t("codexModel"),
        claude: t("agentClaude"),
        api: t("apiAgent"),
        unknown: t("agentUnknown"),
      })
    : undefined;
  const alerts = new Set(
    sorted.filter((x) => contextAlert(x, api.connected, api.threshold)),
  );
  const plan = runPlan(c, item?.fact);
  const step = plan?.draft.steps.find((s) => s.stepId === item?.fact?.stepId);
  const live = api.connected && !api.replaying;
  const control = live && controllableStep(c, item);
  const canAsk = (row: Instance) => live && !!api.steer && canClarify(c, row);
  const action = item && c.attemptActions?.get(item.key);
  const locked = !!action && action !== "refused";
  const lateBinding =
    item?.state === "stopping"
      ? lateBindingEvidence(t, item.stopRequest, item.fact)
      : undefined;
  function interveneTarget(target: Instance, type: AttemptCommand["type"]) {
    const targetControl = live && controllableStep(c, target);
    const targetAction = c.attemptActions?.get(target.key);
    if (
      !c.sessionId ||
      !targetControl ||
      (targetAction && targetAction !== "refused")
    )
      return;
    const f = target.fact;
    if (!f?.stepId || !f.attempt) return;
    // Acting on the automatic first row makes it an explicit selection. Its
    // controls must not jump to a sibling when this attempt finishes.
    if (selected !== target.key) select(target.key, true);
    void api.intervene({
      type,
      sessionId: c.sessionId,
      runId: f.runId,
      revisionId: f.revisionId,
      hash: f.hash,
      stepId: f.stepId,
      attempt: f.attempt,
    });
  }
  function intervene(type: AttemptCommand["type"]) {
    if (item) interveneTarget(item, type);
  }
  const age = (x: Instance) =>
    Math.max(
      0,
      Math.floor(
        ((x.end
          ? Date.parse(x.end)
          : api.connected
            ? now
            : Date.parse(x.updated)) -
          Date.parse(x.start)) /
          1000,
      ),
    );
  return (
    <div className="agent-monitor">
      {!contextOnly && api.projects && (
        <RunBoard
          projects={api.projects}
          t={t}
          view={view}
          change={changeView}
          selected={selected}
        />
      )}
      {!contextOnly && api.connected && !api.replaying && api.resources && (
        <ResourceBoard
          key={JSON.stringify([workspace, c.sessionId, c.threadId])}
          workspace={workspace}
          api={api.resources}
          t={t}
        />
      )}
      {!!c.runGaps?.length && <p role="status">{t("workflow_incomplete")}</p>}
      {list.length >= instanceLimit && (
        <p role="status">
          {t("instanceCapacity").replace("{limit}", String(instanceLimit))}
        </p>
      )}
      {!contextOnly && !filtered && (
        <>
          <small role="note">{t("instanceObservationScope")}</small>
          <div className="instance-filters">
            {(
              [
                ["instanceHide", hide, setHide],
                ["instanceHideChildren", hideChildren, setHideChildren],
              ] as const
            ).map(([key, checked, change]) => (
              <label key={key}>
                <CheckboxControl
                  checked={checked}
                  onCheckedChange={(next) => {
                    if (reveal && selected) select(selected);
                    change(next);
                  }}
                />{" "}
                {t(key)}
              </label>
            ))}
          </div>
          {hidden && (
            <p role="status">
              {t(reveal ? "instanceRevealed" : "instanceFiltered")}
            </p>
          )}
        </>
      )}
      {alerts.size > 0 && (
        <p className="context-alert-count" role="status">
          {t("contextAlerts")
            .replace("{count}", String(alerts.size))
            .replace("{threshold}", String(api.threshold))}
        </p>
      )}
      {filtered ? null : contextOnly && sorted.length ? (
        <Dropdown
          value={item?.key ?? ""}
          label={t("instanceSelect")}
          onChange={chooseInstance}
          options={[
            ...(!item
              ? [{ value: "", label: t("instanceSelect"), disabled: true }]
              : []),
            ...sorted.map((x) => ({
              value: x.key,
              label: alerts.has(x)
                ? `${t("contextAlertLabel")} · ${label(x)}`
                : label(x),
            })),
          ]}
        />
      ) : (
        sorted.map((x) => {
          const window = visibleWindow(x, api.connected);
          const rowControl = !contextOnly && live && controllableStep(c, x);
          const rowAction = c.attemptActions?.get(x.key);
          const rowLocked = !!rowAction && rowAction !== "refused";
          return (
            <div
              key={x.key}
              className="instance-entry-row"
              style={{ marginInlineStart: (tree.depth.get(x.key) ?? 0) * 10 }}
            >
              <Button
                className="instance-entry"
                aria-pressed={item === x}
                onClick={() => chooseInstance(x.key)}
              >
                <strong>{label(x)}</strong>
                <small>
                  {instanceStatus(t, x, api.connected)} · {age(x)}{" "}
                  {t("secondsUnit")}{" "}
                  {x.role === "child" && x.turn && ` · ${x.turn.slice(-8)}`}
                  {window && ` · ${window.percent}%`}
                  {alerts.has(x) && ` · ${t("contextAlertLabel")}`}
                </small>
              </Button>
              {rowControl && canAsk(x) && (
                <Button
                  type="button"
                  className="instance-entry-ask"
                  aria-label={`${t("steerAsk")}: ${label(x)}`}
                  onClick={() => {
                    if (selected !== x.key) select(x.key, true);
                    setFocusTarget(x);
                  }}
                >
                  {t("steerAsk")}
                </Button>
              )}
              {rowControl && (
                <Button
                  type="button"
                  className="instance-entry-stop"
                  aria-label={`${t("stopAttempt")}: ${label(x)}`}
                  title={t("stopAttempt")}
                  disabled={rowLocked}
                  onClick={() => interveneTarget(x, "attempt.stop")}
                >
                  {t("stop")}
                </Button>
              )}
            </div>
          );
        })
      )}
      {missing && <p role="status">{t("instanceMissing")}</p>}
      {!filtered && !item && !missing && !hidden && (
        <PanelEmpty icon={contextOnly ? "layers" : "robot"}>
          {t(contextOnly ? "contextUnrecorded" : "agentInstancesEmpty")}
        </PanelEmpty>
      )}
      {item && (
        <article
          ref={detail}
          tabIndex={-1}
          aria-label={label(item)}
          className="instance-detail"
        >
          <strong
            className={
              !contextOnly && !filtered && sorted.length === 1
                ? "sr-only"
                : undefined
            }
          >
            {label(item)}
          </strong>
          {identity && <AgentIdentityBadge identity={identity} />}
          {item.role === "child" && (
            <small>
              {t(
                item.source === "native_subagent"
                  ? "agentSourceNativeChild"
                  : "agentSourceUnknown",
              )}
            </small>
          )}
          <small className="instance-identity">
            {item.thread} {item.turn}
          </small>
          {!contextOnly && (
            <>
              <AttemptSteering
                key={JSON.stringify([
                  workspace,
                  c.sessionId,
                  item.key,
                  item.thread,
                  item.turn,
                ])}
                t={t}
                item={item}
                sessionId={c.sessionId}
                connected={live}
                send={canAsk(item) ? api.steer : undefined}
                pin={() => {
                  if (selected === undefined) select(item.key, true);
                }}
              />
              {item.fact && control && (
                <div className="attempt-actions">
                  <Button
                    disabled={locked}
                    onClick={() => intervene("attempt.stop")}
                  >
                    {t("stop")}
                  </Button>
                  {(item.fact.attempt ?? 1) <=
                    control.retryPolicy.maxRetries && (
                    <Button
                      disabled={locked}
                      onClick={() => intervene("attempt.retry")}
                    >
                      {t("instanceRestart")}
                    </Button>
                  )}
                  {(action === "sending" || action === "accepted") && (
                    <p role="status">
                      {t(
                        action === "sending"
                          ? "instanceActionSending"
                          : "instanceActionAccepted",
                      )}
                    </p>
                  )}
                  {action === "refused" && (
                    <p role="alert">{t("runRefused")}</p>
                  )}
                  {action === "unknown" && (
                    <p role="alert">{t("instanceActionUnknown")}</p>
                  )}
                </div>
              )}
            </>
          )}
          {item.progress && (
            <div className="instance-observation">
              <strong>{t("agentProgress")}</strong>
              <pre>{item.progress}</pre>
            </div>
          )}
          {item.result && (
            <div className="instance-observation">
              <strong>{t("agentResult")}</strong>
              <pre>{item.result}</pre>
              <MessageActions text={item.result} t={t} copyable />
            </div>
          )}
          {item.fact?.state === "started" && (
            <small>{instanceStatus(t, item, api.connected)}</small>
          )}
          {item.fact?.attempt && item.fact.state !== "started" && (
            <small className="instance-attempt">
              {(!lateBinding || !api.connected) &&
                `${instanceStatus(t, item, api.connected)} · `}
              {t("workflowAttempt").replace(
                "{number}",
                String(item.fact.attempt),
              )}{" "}
              · {lateBinding ?? `${t("flowEvidence")} #${item.fact.index}`}
            </small>
          )}
          <div className="record-links">
            <ResourceLink t={t} to={agentAddress(item)}>
              {t("deskOpenAgent")}
            </ResourceLink>
            {!contextOnly && (
              <ResourceLink t={t} to={agentAddress(item, "input")}>
                {t("panelContext")}
              </ResourceLink>
            )}
            {item.fact?.state !== "started" && (
              <ResourceLink t={t} to={attemptAddress(item.fact)} />
            )}
          </div>
          {parent ? (
            <Button
              className="instance-parent"
              type="button"
              onClick={() => {
                locating.current = parent;
                select(parent.key, true);
              }}
            >
              {t("instanceViewParent")} · {label(parent)}
            </Button>
          ) : item.parent ? (
            <small>
              {t("instanceDetached")} · {item.parent}
            </small>
          ) : null}
          {step && (
            <>
              <p>
                {step.title} · {step.executorProfileId}
              </p>
              <p>{step.description}</p>
              {plan && <WorktreeBaseline t={t} revision={plan} />}
              <small>
                {t("planScope")} · {step.workspaceScope.join(", ") || "—"}
              </small>
            </>
          )}
          {item.fact?.state === "failed" && (
            <p role="status">
              {executionError(t, item.fact.state, item.fact.detail)}
            </p>
          )}
          {!contextOnly && (
            <>
              {item.output && (
                <div className="instance-observation">
                  <pre>{item.output}</pre>
                  {item.end && item.role !== "main" && (
                    <MessageActions text={item.output} t={t} copyable />
                  )}
                </div>
              )}
              {item.files?.length ? (
                <InstanceFiles
                  conversation={c}
                  workspace={workspace}
                  item={item}
                  t={t}
                  open={openDiagram}
                />
              ) : null}
            </>
          )}
          <ContextInspector
            key={item.key}
            item={item}
            t={t}
            language={language}
            threshold={api.threshold}
            connected={api.connected}
          />
          <InstanceTools
            key={`tools:${item.key}`}
            item={item}
            t={t}
            language={language}
            connected={api.connected}
            conversation={c}
            contextOnly={contextOnly}
          />
        </article>
      )}
    </div>
  );
}
