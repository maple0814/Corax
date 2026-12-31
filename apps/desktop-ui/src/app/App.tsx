import { Link } from "../components/ui/Link.js";
import { Dialog } from "@base-ui/react/dialog";
import type { ModalHandle } from "../components/ui/Modal.js";
import { Button } from "@base-ui/react/button";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import { DeskContext, useSessionDesk } from "../features/desk/use-desk.js";
import { routePrompt } from "@corax/protocol";
import {
  commandBinding,
  commandPanel,
} from "../features/workbench/local-commands.js";
import { ProjectHost, type ProjectNavigation } from "./ProjectHost.js";
import type { useConversation } from "./use-conversation.js";
import { sessionLabel } from "./session-labels.js";
import { useSidebarNavigation } from "./use-sidebar-navigation.js";
import { useMonitorNotice } from "../features/workbench/use-monitor-notice.js";
import { NativeHistory } from "../features/workbench/NativeHistory.js";
import { MainAgent } from "../features/workbench/MainAgent.js";
import { translate } from "../i18n/index.js";
import {
  ActivityDrawer,
  type MonitorHandle,
} from "../components/ActivityDrawer.js";
import { followupDraft } from "../features/workbench/followup-draft.js";
import { ConversationView } from "../components/ConversationView.js";
import { Icon } from "../components/Icon.js";
import { SettingsPage } from "../components/SettingsPage.js";
import { Sidebar } from "../components/Sidebar.js";
import { WorkspaceHeader } from "../components/WorkspaceHeader.js";
import {
  connectionInfo,
  workspaceInfo,
  paneSizes,
  type SettingsSection,
} from "./workbench.js";
import { usePreferences } from "../features/preferences/use-preferences.js";
import { OnboardingFlow } from "../features/onboarding/OnboardingFlow.js";
import { StartupSplash } from "../features/startup/StartupSplash.js";
import {
  composingKey,
  workbenchShortcut,
} from "../features/preferences/keyboard.js";

import {
  PreferencesContext,
  useDesktopAppearance,
} from "../features/preferences/runtime.js";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { uninstallApi } from "../runner/uninstall.js";

function App(): ReactElement {
  const shared = usePreferences();
  useDesktopAppearance(shared.preferences);
  return (
    <PreferencesContext value={shared.preferences}>
      <StartupSplash />
      <ProjectHost
        render={(api, projects, channels) => (
          <OnboardingFlow
            api={api}
            language={shared.preferences.general.language}
            setLanguage={(language) => shared.updates.general({ language })}
          >
            {(setup, progressFailed, openSetup) => (
              <Workbench
                onSetup={setup}
                openSetup={openSetup}
                progressFailed={progressFailed}
                key={projects.active}
                {...shared}
                conversationApi={api}
                projects={projects}
                channels={channels}
              />
            )}
          </OnboardingFlow>
        )}
      />
    </PreferencesContext>
  );
}
function Workbench({
  onSetup,
  openSetup,
  progressFailed,
  preferences,
  storageFailed,
  updates,
  conversationApi,
  projects,
  channels,
}: ReturnType<typeof usePreferences> & {
  onSetup?: () => void;
  openSetup: () => void;
  progressFailed: boolean;
  conversationApi: ReturnType<typeof useConversation>;
  projects: ProjectNavigation;
  channels: ReturnType<typeof useConversation>["manageChannel"];
}): ReactElement {
  const { language } = preferences.general;
  const [settings, setSettings] = useState<SettingsSection>();
  const settingsOpen = !!settings;
  const { isCompact, sidebarOpen, closeSidebar, toggleSidebar } =
    useSidebarNavigation(settingsOpen);
  const [width, setWidth] = useState(paneSizes.left.initial);
  const [promptOpen, setPromptOpen] = useState(false);
  const commandDialog = useRef<ModalHandle>(null);
  const monitor = useRef<MonitorHandle>(null);
  const mac = navigator.platform.startsWith("Mac");
  const showCommands = useCallback(() => {
    setPromptOpen(false);
    commandDialog.current?.showModal();
  }, []);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const t = useCallback(
    (key: Parameters<typeof translate>[1]) => translate(language, key),
    [language],
  );

  const {
    runnerState,
    failure,
    workspaceFailure: selectionFailure,
    workspaceSelecting,
    dismissFailure,
    dispatch,
    workspace: selectedWorkspace,
    gitBranch,
    models,
    modelSelection,
    setModelSelection,
    codexVersion,
    conversation,
    sessions,
    isBusy,
    canStop,
    draft,
    setDraft,
    sendTurn,
    openSession,
    stopTurn,
    respondToApproval,
    respondToUserInput,
    reconnect,
    selectWorkspace,
    newConversation,
  } = conversationApi;
  const workspaceFailure = projects.failure ?? selectionFailure;
  const addProject = async () => {
    setPromptOpen(false);
    if (isCompact) closeSidebar();
    await projects.add();
  };
  useEffect(() => {
    if (conversationApi.runnerState === "ready" && projects.rows.length > 1)
      void conversationApi.manageProvider({
        type: "provider.manage",
        action: "list",
      });
  }, [
    conversationApi.runnerState,
    conversationApi.manageProvider,
    projects.rows.length,
  ]);
  const workspace = useMemo(
    () =>
      selectedWorkspace
        ? workspaceInfo(selectedWorkspace, codexVersion, gitBranch)
        : undefined,
    [codexVersion, gitBranch, selectedWorkspace],
  );
  const desk = useSessionDesk(selectedWorkspace, conversation);
  const { panel, setPanel } = desk;
  const maximized = !!panel && desk.state.wide;
  const connection = connectionInfo(runnerState, conversation);
  const selectedRow = sessions.find(
    (session) =>
      session.id === conversation.sessionId &&
      session.threadId === conversation.threadId,
  );
  const title = conversation.sessionId
    ? selectedRow
      ? sessionLabel(selectedRow, t)
      : t("conversation")
    : t("newThread");
  const chooseProject = async () => {
    if (isBusy || workspaceSelecting || projects.pending) return;
    if (projects.active !== "main") return addProject();
    if (await selectWorkspace()) {
      setSearchOpen(false);
      setSearchQuery("");
      setPanel(undefined);
      setSettings(undefined);
      if (isCompact) closeSidebar();
    }
  };
  const showProject = () =>
    workspace ? setSettings("project") : void chooseProject();
  const runnerReady = runnerState === "ready" && Boolean(workspace);
  const providerRunnerReady =
    runnerState === "ready" && conversationApi.providerRunnerReady;
  useMonitorNotice(
    conversation.monitorNotice,
    preferences.general,
    runnerReady &&
      !workspaceSelecting &&
      !conversation.historyReadOnly &&
      !isCompact &&
      !settingsOpen &&
      !promptOpen &&
      !searchOpen &&
      !panel,
    setPanel,
    (instanceKey) => monitor.current?.openByKey(instanceKey) ?? false,
  );
  const showSearch = useCallback((): void => {
    setSearchOpen(true);
    document
      .querySelector<HTMLInputElement>(".conversation-search input")
      ?.focus();
    if (isCompact) closeSidebar();
  }, [isCompact, closeSidebar]);
  const newThread = useCallback((): void => {
    if (isBusy) return;
    setSearchOpen(false);
    setSearchQuery("");
    if (isCompact) closeSidebar();
    void newConversation();
  }, [isBusy, isCompact, newConversation, closeSidebar]);
  useEffect(() => {
    if (settingsOpen) setPromptOpen(false);
  }, [settingsOpen]);
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" && !event.metaKey && !event.ctrlKey) return;
      const modal = settingsOpen || !!document.querySelector("dialog[open]");
      if (
        !modal &&
        !event.defaultPrevented &&
        !composingKey(event) &&
        !event.repeat &&
        !event.altKey &&
        event.shiftKey &&
        event.key.toLowerCase() === "p" &&
        (mac
          ? event.metaKey && !event.ctrlKey
          : event.ctrlKey && !event.metaKey)
      ) {
        event.preventDefault();
        showCommands();
        return;
      }
      if (
        modal &&
        event.key === "Escape" &&
        (event.repeat || composingKey(event))
      )
        event.preventDefault();
      const action = workbenchShortcut(event, {
        modal,
        sidebar: isCompact && sidebarOpen,
        prompts: promptOpen,
        search: searchOpen,
      });
      if (!action) return;
      if (event.key !== "Escape") event.preventDefault();
      if (action === "settings") setSettings("general");
      else if (action === "new") newThread();
      else if (action === "find") showSearch();
      else if (action === "sidebar") closeSidebar();
      else if (action === "prompts") setPromptOpen(false);
      else if (action === "search") setSearchOpen(false);
      else if (maximized) desk.maximize();
      else setPanel(undefined);
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [
    newThread,
    settingsOpen,
    showSearch,
    promptOpen,
    searchOpen,
    isCompact,
    sidebarOpen,
    closeSidebar,
    setPanel,
    maximized,
    desk.maximize,
    showCommands,
    mac,
  ]);
  return (
    <PreferencesContext value={preferences}>
      <DeskContext value={desk}>
        <div
          style={{ "--sidebar-width": `${width}px` } as React.CSSProperties}
          className={`corax-shell ${navigator.platform.startsWith("Mac") ? "macos" : ""} ${sidebarOpen ? "sidebar-open" : "sidebar-closed"}`}
        >
          <Link className="skip-link" href="#conversation">
            {t("skipToConversation")}
          </Link>
          <div className="navigation-slot" inert={maximized}>
            <Sidebar
              key={selectedWorkspace}
              {...{
                t,
                language,
                workspace,
                conversation,
                providers: conversationApi.providers,
                sessions,
                sessionPage: conversationApi.sessionPage,
                onMoreSessions: conversationApi.loadMoreSessions,
                onRenameSession: conversationApi.renameSession,
                sessionTitlesSupported: conversationApi.sessionTitlesSupported,
                onSearchMessages:
                  runnerState === "ready"
                    ? conversationApi.searchMessages
                    : undefined,
                open: sidebarOpen,
                onToggle: toggleSidebar,
                onNew: newThread,
                connection,
                width,
                setWidth,
                onSelectSession: (sessionId: string, threadId?: string) => {
                  setSearchOpen(false);
                  setSearchQuery("");
                  if (isCompact) closeSidebar();
                  void openSession(sessionId, threadId);
                },
                onPreviewSession: conversationApi.previewSession,
                compact: isCompact,
                onSettings: () => setSettings("general"),
                onProjectSettings: showProject,
                onSelectWorkspace: () => void chooseProject(),
                projects,
                onAddProject: addProject,
                replaying: conversationApi.replaying,

                workspaceSelecting,
                busy:
                  isBusy || workspaceSelecting || runnerState === "connecting",
              }}
            />
          </div>
          {isCompact && sidebarOpen && (
            <Button
              className="sidebar-backdrop"
              type="button"
              onClick={closeSidebar}
              aria-label={t("closeNavigation")}
            />
          )}
          <main
            className={`corax-main ${panel ? "with-panel" : ""}`}
            id="conversation"
            tabIndex={-1}
          >
            {settingsOpen && (
              <SettingsPage
                {...{
                  t,
                  language,
                  generalPreferences: preferences.general,
                  appearancePreferences: preferences.appearance,
                  updateGeneral: updates.general,
                  updateAppearance: updates.appearance,
                  resetAppearance: updates.resetAppearance,
                  preferencesStorageFailed: storageFailed,
                  active: settings,
                  policyApi: runnerReady ? conversationApi : undefined,
                  storage: conversationApi.storage,
                  onSelect: setSettings,
                  workspace,
                  onBack: () => {
                    setSettings(undefined);
                    if (isCompact) closeSidebar();
                  },
                  onChoose: () => void chooseProject(),
                  additionalProject: projects.active !== "main",
                  uninstall: uninstallApi,
                  onExit: () => void getCurrentWindow().close(),
                  busy: isBusy || workspaceSelecting,
                  models,
                  modelCatalog: conversationApi.catalog,
                  displayedModelId:
                    conversationApi.mainAgent.selected === "codex"
                      ? (modelSelection ?? conversationApi.threadModel)?.id
                      : conversationApi.mainAgent.selected,
                  providers: conversationApi.providers,
                  openSetup,
                  providerDiscovery: conversationApi.providerDiscovery,
                  manageProvider:
                    runnerReady || providerRunnerReady
                      ? conversationApi.manageProvider
                      : undefined,
                  probeProvider:
                    runnerReady || providerRunnerReady
                      ? conversationApi.probeProvider
                      : undefined,
                  providerError: conversationApi.providerError,
                  providerBusy: conversationApi.providerBusy,
                  channelApi:
                    runnerReady || providerRunnerReady ? channels : undefined,
                  agentAuth: runnerReady
                    ? conversationApi.requestAgentAuth
                    : undefined,
                  agentAuthScope: conversationApi.historyRunnerId,
                  workspaceFailure,
                  apiEnabled: conversationApi.apiEnabled,
                  extension: runnerReady
                    ? conversationApi.extension
                    : undefined,
                  memory: runnerReady ? conversationApi.memory : undefined,
                  memoryModel:
                    conversationApi.mainAgent.selected === "codex"
                      ? modelSelection?.id
                      : undefined,
                  sessionId: conversation.sessionId,
                  backup: runnerReady
                    ? conversationApi.backupHistory
                    : undefined,
                  codexVersion,
                }}
              />
            )}
            <div className="work-column" inert={maximized}>
              <WorkspaceHeader
                {...{
                  t,
                  language,
                  workspace,
                  connection,
                  conversation,
                  sidebarOpen,
                  title,
                  busy: isBusy || workspaceSelecting,
                  onNew: newThread,
                  onProject: showProject,
                  onChoose: () => void addProject(),
                  adding: projects.pending,
                  onPanel: () => (panel ? setPanel() : desk.resume()),
                  panelOpen: !!panel,
                  onPrompts: () => setPromptOpen(!promptOpen),
                  promptDisabled:
                    !runnerReady ||
                    isBusy ||
                    workspaceSelecting ||
                    conversation.historyReadOnly,
                  onReconnect: reconnect,
                  onMobileMenu: toggleSidebar,
                  onSearch: showSearch,
                }}
              />
              {(conversation.error ||
                workspaceFailure ||
                (workspace && failure)) && (
                <div className="error-banner" role="alert">
                  <Icon name="activity" size={16} />
                  <span>
                    {conversation.error
                      ? t(conversation.error)
                      : t(workspaceFailure ?? failure ?? "commandFailed")}
                  </span>
                  <Button
                    type="button"
                    onClick={() => {
                      projects.dismiss();
                      dismissFailure();
                      dispatch({ type: "clear_error" });
                    }}
                    aria-label={t("dismissError")}
                  >
                    <Icon name="close" size={15} />
                  </Button>
                </div>
              )}
              {runnerReady && (
                <div className="agent-controls">
                  <MainAgent
                    model={conversationApi.mainAgent}
                    providers={conversationApi.providers}
                    t={t}
                    disabled={isBusy || conversation.historyReadOnly}
                  />
                  <NativeHistory
                    key={JSON.stringify([
                      selectedWorkspace,
                      conversationApi.historyRunnerId,
                      conversationApi.profile?.instanceId,
                      conversation.sessionId,
                      conversation.threadId,
                      conversation.continuation,
                    ])}
                    api={conversationApi}
                    t={t}
                  />
                </div>
              )}
              {conversation.historyReadOnly && (
                <div className="history-readonly-notice" role="status">
                  {t(
                    conversation.selectionBlocked
                      ? "historySelectionNeeded"
                      : conversation.rebuildPending
                        ? "rebuildUncertain"
                        : "historyReadOnlyNotice",
                  )}
                  {conversation.selectionBlocked && conversation.sessionId && (
                    <Button
                      type="button"
                      disabled={!runnerReady || isBusy || workspaceSelecting}
                      onClick={() => void openSession(conversation.sessionId!)}
                    >
                      {t("historyRetryOpen")}
                    </Button>
                  )}
                </div>
              )}
              <ConversationView
                onSetup={onSetup}
                progressFailed={progressFailed}
                onOpenAgent={(item) => monitor.current?.open(item)}
                commandDialog={commandDialog}
                canCompact={conversationApi.canCompact}
                onExecutorChange={conversationApi.onExecutorChange}
                chatPermission={conversationApi.chatPermission}
                main={conversationApi.mainAgent.selected}
                policy={conversationApi.policy}
                profile={conversationApi.profile}
                onWorkspace={() => void chooseProject()}
                onContext={() => setPanel("context")}
                onCommandPanel={setPanel}
                providers={
                  conversationApi.providerBusy
                    ? undefined
                    : conversationApi.providers
                }
                routingError={conversationApi.providerError}
                onManageProviders={() => setSettings("providers")}
                exportReport={conversationApi.exportReport}
                reviewPlan={conversationApi.reviewPlan}
                {...{
                  t,
                  language,
                  conversation,
                  workspace,
                  runnerReady: runnerReady && !conversation.historyReadOnly,
                  replaying: conversationApi.replaying,
                  busy: isBusy || workspaceSelecting,
                  canStop,
                  draft,
                  setDraft,
                  retryTurn: conversationApi.retryTurn,
                  sendTurn: async (
                    text,
                    selection,
                    executor,
                    secondExecutor,
                  ) => {
                    const route = routePrompt(text);
                    if (route === "stop") return;
                    const destination = commandPanel(route);
                    if (destination) {
                      setPanel(destination);
                      setDraft("");
                      return;
                    }
                    await sendTurn(text, selection, executor, secondExecutor);
                  },
                  models: conversationApi.catalog,
                  threadModel: conversationApi.threadModel,
                  modelSelection,
                  setModelSelection,
                  stopTurn,
                  respondToApproval,
                  respondToUserInput,
                  onLoadOlder: conversationApi.loadTranscriptOlder,
                  onPrompts: () => setPromptOpen((value) => !value),
                  promptsOpen: promptOpen,
                  onClearSearch: () => {
                    setSearchOpen(false);
                    setSearchQuery("");
                  },
                  searchQuery: searchOpen ? searchQuery : "",
                  searchOpen,
                  onSearchChange: setSearchQuery,
                  promptDisabled:
                    !runnerReady ||
                    isBusy ||
                    workspaceSelecting ||
                    conversation.historyReadOnly,
                }}
              />
              <Dialog.Root
                modal={false}
                open={promptOpen}
                onOpenChange={setPromptOpen}
              >
                {/* Do not depend on an exit animation frame in a covered WebView. */}
                {promptOpen && (
                  <Dialog.Portal>
                    <Dialog.Popup
                      className="prompt-popover"
                      id="quick-prompts"
                      aria-label={t("prompts")}
                    >
                      <div className="prompt-popover-heading">
                        <span>{t("prompts")}</span>
                        <Button
                          type="button"
                          onClick={() => setPromptOpen(false)}
                          aria-label={t("close")}
                        >
                          <Icon name="close" size={15} />
                        </Button>
                      </div>
                      {draft && (
                        <div className="prompt-popover-heading" role="status">
                          {t("followupOccupied")}
                        </div>
                      )}
                      {(
                        [
                          "summarizeWorkspace",
                          "findImprovement",
                          "explainRunning",
                        ] as const
                      ).map((key) => (
                        <Button
                          type="button"
                          key={key}
                          disabled={
                            !runnerReady ||
                            isBusy ||
                            workspaceSelecting ||
                            conversation.historyReadOnly ||
                            !!draft
                          }
                          onClick={() => {
                            setPromptOpen(false);
                            void sendTurn(t(key));
                          }}
                        >
                          {t(key)}
                          <Icon name="right" size={14} />
                        </Button>
                      ))}
                      <Button type="button" onClick={showCommands}>
                        {t("commandOpen")}
                        <kbd>{commandBinding(mac).name}</kbd>
                      </Button>
                    </Dialog.Popup>
                  </Dialog.Portal>
                )}
              </Dialog.Root>
            </div>
            <ActivityDrawer
              monitorRef={monitor}
              providers={conversationApi.providers}
              workspace={selectedWorkspace}
              followup={
                !workspaceSelecting
                  ? followupDraft(draft, setDraft, () => setPanel(undefined))
                  : undefined
              }
              diagram={runnerReady ? conversationApi.diagram : undefined}
              adjust={
                runnerReady && !isBusy && !conversation.historyReadOnly
                  ? conversationApi.adjust
                  : undefined
              }
              api={{
                connected: runnerReady,
                replaying: conversationApi.replaying,
                threshold: conversationApi.policy?.threshold ?? 80,
                intervene: conversationApi.intervene,
                steer: conversationApi.steer,
              }}
              {...{
                t,
                language,
                conversation,
                panel,
                setPanel,
                active: isBusy,
              }}
            />
          </main>
        </div>
      </DeskContext>
    </PreferencesContext>
  );
}
export { App };
