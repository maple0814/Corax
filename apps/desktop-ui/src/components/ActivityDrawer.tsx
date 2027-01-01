import { Overview, InlineDiff } from "../features/desk/Overview.js";
import { resolveRun } from "../features/workbench/run-rows.js";
import { Button } from "@base-ui/react/button";
import { DeskBar } from "../features/desk/DeskBar.js";
import { useDesk, useDeskScroll } from "../features/desk/use-desk.js";
import { panels } from "../features/desk/resources.js";
import { RecordView } from "../features/desk/Records.js";
import { Plans } from "../features/desk/PlanDocument.js";
import { Trajectory } from "../features/desk/Trajectory.js";
import {
  ImplementationPanel,
  type DiagramApi,
} from "../features/workbench/ImplementationPanel.js";
import {
  WorkflowPanel,
  type Adjust,
} from "../features/workbench/WorkflowPanel.js";
import type { FollowupDraft } from "../features/workbench/followup-draft.js";
import {
  AgentMonitor,
  type MonitorApi,
} from "../features/workbench/AgentMonitor.js";
import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type Ref,
} from "react";
import type { Instance } from "../features/workbench/agent-projection.js";
import { useDiagramReturn } from "../features/workbench/use-diagram-return.js";
import { useInstanceFocus } from "../features/workbench/use-instance-focus.js";
import { conversationScope } from "../app/window-selection.js";
import {
  rememberMonitor,
  selectedMonitor,
  type MonitorSelections,
} from "../features/workbench/monitor-selection.js";
import type { ConversationUiState } from "../app/conversation-state.js";
import {
  paneSizes,
  type Localized,
  type LocalizedView,
  type WorkPanel,
} from "../app/workbench.js";
import { ActivityEntry } from "../features/activity/ActivityEntry.js";
import { closeUnconfirmed } from "../features/activity/projection.js";
import { HistoryDetails } from "./HistoryDetails.js";
import { PaneDivider } from "./PaneDivider.js";
import { Icon } from "./Icon.js";
import { PanelEmpty } from "./PanelEmpty.js";

export type MonitorHandle = {
  open: (item: Instance) => void;
  openByKey: (key: string) => boolean;
};

function PanelIntro({ panel, t }: Localized & { panel: WorkPanel }) {
  const [icon, , label, description] = panels[panel];
  return (
    <header className="desk-panel-intro sr-only" data-panel={panel}>
      <span className="desk-panel-intro-icon">
        <Icon name={icon} size={17} />
      </span>
      <div>
        <h2>{t(label)}</h2>
        <p>{t(description)}</p>
      </div>
    </header>
  );
}

type Props = LocalizedView & {
  project?: import("../app/workbench.js").Workspace;
  stats?: NonNullable<
    import("../features/composer/desk-control.js").DeskControl["snapshot"]
  >["stats"];
  monitorRef?: Ref<MonitorHandle>;
  workspace: string | undefined;
  conversation: ConversationUiState;
  panel?: WorkPanel;
  diagram?: DiagramApi;
  setPanel: (panel?: WorkPanel) => void;
  active: boolean;
  api: MonitorApi;
  providers?: import("@corax/protocol").ProviderSettings;
  adjust?: Adjust;
  followup?: Omit<FollowupDraft, "workspace">;
};
export function ActivityDrawer({
  monitorRef,
  project,
  stats,
  workspace,
  t,
  language,
  conversation,
  panel,
  setPanel,
  active,
  api,
  providers,
  adjust,
  diagram,
  followup,
}: Props): ReactElement {
  const [choices, setChoices] = useState<MonitorSelections>(() => new Map());
  const [reveal, setReveal] = useState<string>();
  const scope = conversationScope(workspace, conversation);
  const trip = useDiagramReturn(scope, conversation, panel);
  const rows = conversation.instances ?? [];
  const selected = selectedMonitor(choices, scope, rows);
  function choose(key: string, revealTarget = false) {
    if (!scope) return;
    setChoices((previous) => rememberMonitor(previous, scope, rows, key));
    setReveal(revealTarget ? scope : undefined);
  }
  function openInstance(key: string) {
    if (!scope) return;
    focusInstance(key);
    choose(key, true);
    setPanel("agents");
  }
  const [initialWidth, setInitialWidth] = useState(paneSizes.right.initial);
  useLayoutEffect(() => {
    if (reveal && (reveal !== scope || !panel)) setReveal(undefined);
  }, [panel, scope, reveal]);
  const open = !!panel;
  const desk = useDesk();
  const width =
    panel === "overview" ? 286 : (desk?.state.width ?? initialWidth);
  const setWidth = desk?.resize ?? setInitialWidth;
  const scroll = useDeskScroll(open);
  const focusInstance = useInstanceFocus(scroll, panel, scope, selected);
  useLayoutEffect(() => {
    const projects = api.projects;
    const target = projects?.runTarget;
    if (!target) return;
    projects.locateRun?.();
    if (projects.active !== target.key) return;
    const match = resolveRun(
      target,
      projects.rows.find((row) => row.key === target.key),
    );
    const valid =
      match &&
      api.connected &&
      !api.replaying &&
      conversation.sessionId === target.session &&
      conversation.threadId === target.thread &&
      rows.some(
        (item) =>
          item.key === target.instance && item.firstSeq === target.firstSeq,
      );
    openInstance(valid ? target.instance : "");
  }, [api.projects?.runTarget]);
  useImperativeHandle(monitorRef, () => ({
    open(item) {
      // A row retained by a previous render cannot redirect the current drawer.
      if (rows.includes(item) && !item.end && item.firstSeq)
        openInstance(item.key);
    },
    openByKey(key) {
      const item = rows.find((x) => x.key === key);
      if (!item || item.role !== "child" || item.end || !item.firstSeq)
        return false;
      openInstance(item.key);
      return true;
    },
  }));
  const wide = open && desk?.state.wide;
  const resource = open ? desk?.current?.resource : undefined;
  const record = resource && resource.kind !== "panel" ? resource : undefined;
  const current = api.connected && !api.replaying;
  const draft =
    !active && scope && workspace && followup
      ? { workspace, ...followup }
      : undefined;
  const docProps = {
    c: conversation,
    workspace,
    t,
    language,
    connected: current,
    threshold: api.threshold,
  };
  const drawer = useRef<HTMLElement>(null);
  const previous = useRef<WorkPanel | undefined>(undefined);
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const container = drawer.current;
    const activeElement = document.activeElement;
    if (!container) return;
    if (panel && !previous.current) {
      opener.current =
        activeElement instanceof HTMLElement ? activeElement : null;
      // Explicit keyboard navigation may move focus, monitor notices must not.
      if (
        activeElement?.matches(
          ".panel-toggle, .activity-drawer-toggle, .composer-context, .desk-link, .task-chip",
        )
      )
        container
          .querySelector<HTMLElement>(".desk-picker")
          ?.focus({ preventScroll: true });
    } else if (!panel && previous.current) {
      if (
        container.contains(activeElement) ||
        activeElement === document.body
      ) {
        const target = opener.current;
        if (
          target &&
          target !== document.body &&
          target.isConnected &&
          target.offsetWidth
        )
          target.focus({ preventScroll: true });
        else
          container
            .closest(".corax-main")
            ?.querySelector<HTMLElement>(".panel-toggle")
            ?.focus();
      }
      opener.current = null;
    }
    previous.current = panel;
  }, [panel]);
  const label = t(panel === "activity" ? "closeActivity" : "activity");
  const activities = current
    ? conversation.activities
    : closeUnconfirmed(conversation.activities);
  const items =
    panel === "evidence" ? activities.filter((a) => a.execution) : activities;
  const title = panel ? panels[panel][1] : "workPanels";
  const monitor = () => (
    <>
      {trip.origin && (
        <Button
          type="button"
          className="diagram-return"
          onClick={() => setPanel("implementation")}
        >
          {t("diagramReturn")}
        </Button>
      )}
      <AgentMonitor
        key={scope}
        conversation={conversation}
        providers={providers}
        workspace={workspace}
        openDiagram={(position) => {
          trip.leave(position);
          setPanel("implementation");
        }}
        t={t}
        language={language}
        api={{ ...api, connected: current }}
        contextOnly={panel === "context"}
        reveal={!!scope && reveal === scope && !!selected}
        selected={selected}
        select={choose}
      />
    </>
  );
  const activity = () => (
    <>
      {conversation.sessionId && panel === "activity" && (
        <HistoryDetails
          key={conversation.sessionId}
          conversation={conversation}
          t={t}
          language={language}
        />
      )}
      <div className="activity-list">
        {items.length === 0 ? (
          <PanelEmpty icon={panel === "evidence" ? "changes" : "activity"}>
            {t(panel === "evidence" ? "noEvidence" : "activityEmpty")}
          </PanelEmpty>
        ) : (
          items.map((activity) => (
            <ActivityEntry
              key={activity.id}
              activity={activity}
              t={t}
              language={language}
            />
          ))
        )}
      </div>
    </>
  );
  const views: Record<WorkPanel, () => ReactElement> = {
    overview: () => (
      <Overview
        language={language}
        c={conversation}
        t={t}
        project={project}
        stats={stats}
        api={api}
        panel={setPanel}
      />
    ),
    diff: () => <InlineDiff t={t} />,
    agents: monitor,
    context: monitor,
    activity,
    evidence: activity,
    plans: () => <Plans {...docProps} />,
    trajectory: () => <Trajectory {...docProps} />,
    implementation: () => (
      <ImplementationPanel
        key={scope}
        conversation={conversation}
        workspace={workspace}
        origin={trip.origin}
        open={(key, from) => {
          trip.leave(from);
          openInstance(key);
        }}
        t={t}
        language={language}
        api={current ? diagram : undefined}
        draft={current ? draft : undefined}
        busy={active}
      />
    ),
    workflow: () => (
      <WorkflowPanel
        key={scope}
        workspace={workspace}
        draft={draft}
        t={t}
        language={language}
        connected={current}
        conversation={conversation}
        inspect={diagram}
        adjust={adjust}
        open={openInstance}
      />
    ),
  };
  return (
    <section
      ref={drawer}
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          !event.nativeEvent.isComposing &&
          !event.defaultPrevented &&
          !(event.target as HTMLElement).closest("input,textarea,[role=dialog]")
        ) {
          event.stopPropagation();
          event.preventDefault();
          if (wide) desk?.maximize();
          else if (panel !== "overview" && desk?.canBack) desk.back();
          else setPanel();
        }
      }}
      style={{ "--monitor-width": `${width}px` } as React.CSSProperties}
      className={`activity-drawer ${wide ? "is-maximized" : ""} ${open ? "is-open" : ""} ${active ? "is-active" : ""}`}
      aria-label={t("workPanels")}
      data-testid="activity-drawer"
    >
      {open && !wide && panel !== "overview" && (
        <PaneDivider side="right" t={t} width={width} setWidth={setWidth} />
      )}
      <Button
        className="activity-drawer-toggle icon-button"
        type="button"
        onClick={() => setPanel(panel === "activity" ? undefined : "activity")}
        aria-expanded={panel === "activity"}
        aria-controls="codex-activity-drawer"
        aria-label={label}
        title={label}
      >
        <Icon name="activity" size={16} />
      </Button>
      <div
        className="activity-drawer-body"
        id="codex-activity-drawer"
        aria-label={t(title)}
        aria-hidden={!open}
      >
        {panel && (
          <DeskBar key={scope} t={t} panel={panel} setPanel={setPanel} />
        )}
        {panel && api.connected && api.replaying && (
          <p role="status" className="observation-sync">
            {t("observationSync")}
          </p>
        )}
        <div
          className="panel-scroll"
          ref={scroll}
          role="tabpanel"
          id="desk-content"
          aria-label={t(title)}
          key={JSON.stringify([
            desk?.scope ?? scope,
            record ? desk?.current?.id : panel === "context" ? "agents" : panel,
          ])}
        >
          {panel && <PanelIntro panel={panel} t={t} />}
          {record ? (
            <div className="work-panel-content" data-panel={panel}>
              <RecordView {...docProps} address={record} />
            </div>
          ) : (
            panel && (
              <div className="work-panel-content" data-panel={panel}>
                {views[panel]()}
              </div>
            )
          )}
        </div>
      </div>
    </section>
  );
}
