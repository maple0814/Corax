import {
  canPickTree,
  type StepProposal,
} from "../features/worktrees/step-proposal.js";
import { useBookmarks } from "../features/bookmarks/use-bookmarks.js";
import { branchOrigin } from "../features/composer/branch-origin.js";
import { InboxFocus } from "../features/inbox/InboxFocus.js";
import { GlobalSearch } from "../features/global-search/GlobalSearch.js";
import { SearchLocation } from "../features/global-search/SearchLocation.js";
import { currentLocation, visit } from "../features/global-search/visit.js";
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
import { ReadingContext } from "../features/sessions/use-resume-state.js";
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
import { TreePicker } from "../features/worktrees/TreePicker.js";
import { SourceContext } from "../features/studio/OpenSource.js";
import { Studio, useStudio } from "../features/studio/Studio.js";
import { ReviewPanel } from "../features/composer/ReviewPanel.js";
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
import type { usePreferences } from "../features/preferences/use-preferences.js";
import { OnboardingFlow } from "../features/onboarding/OnboardingFlow.js";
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

export default function App({
  shared,
}: {
  shared: ReturnType<typeof usePreferences>;
}): ReactElement {
  useDesktopAppearance(shared.preferences);
  return (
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
  const [settingsTarget, targetSetting] =
    useState<
      import("../features/preferences/settings-catalog.js").SettingsHit
    >();
  const settingsOpen = !!settings;
  const { isCompact, sidebarOpen, closeSidebar, toggleSidebar } =
    useSidebarNavigation(settingsOpen);
  const [width, setWidth] = useState(paneSizes.left.initial);
  const [palette, setPalette] = useState(false);
  const showPalette = useCallback(() => {
    setPromptOpen(false);
    setPalette(true);
  }, []);
  const [promptOpen, setPromptOpen] = useState(false);
  const commandDialog = useRef<ModalHandle>(null);
  const monitor = useRef<MonitorHandle>(null);
  const mac = navigator.platform.startsWith("Mac");
  const showCommands = useCallback(() => {
    setPromptOpen(false);
    commandDialog.current?.showModal();
  }, []);
  const [reviewOpen, review] = useState<
    false | { scope: string; turn?: string; file?: string }
  >(false);
  const reviewScope = JSON.stringify([
    conversationApi.workspace,
    conversationApi.conversation.sessionId,
    conversationApi.conversation.threadId,
  ]);
  const [pickingTree, pickTree] = useState<boolean | StepProposal>(false);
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
    startUnassociated,
    unassociated,
  } = conversationApi;
  const studio = useStudio(
    conversationApi,
    preferences.general,
    updates.general,
  );
  const bookmarks = useBookmarks(
    conversationApi.workspaceDesk,
    !!conversationApi.historyScope && runnerState === "ready",
    conversation,
    JSON.stringify(sessions.map((s) => [s.id, s.marks?.archived])),
  );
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
      selectedWorkspace && !unassociated
        ? workspaceInfo(selectedWorkspace, codexVersion, gitBranch)
        : undefined,
    [codexVersion, gitBranch, selectedWorkspace, unassociated],
  );
  const desk = useSessionDesk(conversationApi.historyScope, conversation);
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
    if (unassociated || projects.active !== "main") return addProject();
    if (await selectWorkspace()) {
      setSearchOpen(false);
      setSearchQuery("");
      setPanel(undefined);
      targetSetting(undefined);
      setSettings(undefined);
      if (isCompact) closeSidebar();
    }
  };
  const showProject = () =>
    workspace ? setSettings("project") : void chooseProject();
  const runnerReady =
    runnerState === "ready" && Boolean(conversationApi.historyScope);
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
      else if (action === "palette") showPalette();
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
    showPalette,
    mac,
  ]);
  return (
    <PreferencesContext value={preferences}>
      <DeskContext value={desk}>
        <SourceContext
          value={
            runnerReady && selectedWorkspace
              ? { call: conversationApi.workspaceDesk, root: selectedWorkspace }
              : undefined
          }
        >
          {palette && (
            <GlobalSearch
              memoryAvailable={runnerReady && !!conversationApi.memory}
              tools={
                runnerReady && selectedWorkspace && !workspaceSelecting
                  ? conversationApi.workspaceDesk
                  : undefined
              }
              t={t}
              projects={projects}
              enabled={runnerReady && !isBusy && !workspaceSelecting}
              close={() => setPalette(false)}
              choose={(item) => {
                setPalette(false);
                if (item.product)
                  return studio.open({
                    page: "library",
                    product: item.product,
                  });
                if (item.file)
                  return studio.open({ page: "terminal", file: item.file });
                if (item.action) {
                  switch (item.action) {
                    case "studioterminal":
                      return studio.open({ page: "terminal" });
                    case "studiolibrary":
                      return studio.open({ page: "library" });
                    case "studiotasks":
                      return studio.open({ page: "tasks" });
                    case "studioextensions":
                      return studio.open({ page: "extensions" });
                    case "newConversation":
                      return newThread();
                    case "addProject":
                      return void addProject();
                    case "settings":
                      targetSetting(item.setting);
                      return setSettings(item.setting?.id ?? "general");
                    case "globalFind":
                      return showSearch();
                    case "globalCommands":
                      return showCommands();
                  }
                }
                setSearchOpen(false);
                setSearchQuery("");
                setPanel(undefined);
                if (isCompact) closeSidebar();
                if (item.project) {
                  projects.setVisit?.();
                  projects.activate(item.project);
                }
                if (item.target)
                  visit(
                    projects,
                    item.target,
                    currentLocation(projects, conversation),
                  );
              }}
            />
          )}
          <div
            style={{ "--sidebar-width": `${width}px` } as React.CSSProperties}
            className={`corax-shell ${navigator.platform.startsWith("Mac") ? "macos" : ""} ${sidebarOpen ? "sidebar-open" : "sidebar-closed"}`}
          >
            <Link className="skip-link" href="#conversation">
              {t("skipToConversation")}
            </Link>
            <div className="navigation-slot" inert={maximized}>
              <Sidebar
                key={conversationApi.historyScope}
                {...{
                  t,
                  language,
                  workspace,
                  conversation,
                  sessions,
                  sessionPage: conversationApi.sessionPage,
                  onMoreSessions: conversationApi.loadMoreSessions,
                  onRenameSession: conversationApi.renameSession,
                  sessionTitlesSupported:
                    conversationApi.sessionTitlesSupported,
                  onSearchMessages:
                    runnerState === "ready"
                      ? conversationApi.searchMessages
                      : undefined,
                  open: sidebarOpen,
                  onToggle: toggleSidebar,
                  onGlobalSearch: showPalette,
                  bookmarks,
                  dueTasks: studio.due
                    ? {
                        count: studio.count,
                        open: () => studio.open({ page: "tasks" }),
                      }
                    : undefined,
                  onInbox: () => {
                    setSearchOpen(false);
                    setSearchQuery("");
                    setPanel(undefined);
                    if (isCompact) closeSidebar();
                  },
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
                    isBusy ||
                    workspaceSelecting ||
                    runnerState === "connecting",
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
                    initialTarget: settingsTarget,
                    draftModelId: draft
                      ? (modelSelection ?? conversationApi.threadModel)?.id
                      : undefined,
                    policyApi: runnerReady ? conversationApi : undefined,
                    storage: conversationApi.storage,
                    onSelect: setSettings,
                    workspace,
                    onBack: () => {
                      targetSetting(undefined);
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
                    discovery:
                      runnerReady && selectedWorkspace && !workspaceSelecting
                        ? conversationApi.workspaceDesk
                        : undefined,
                    extension:
                      runnerReady && !workspaceSelecting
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
                  }}
                />
              )}
              <div className="work-column" inert={maximized}>
                <WorkspaceHeader
                  {...{
                    t,
                    language,
                    workspace,
                    unassociated,
                    connection,
                    conversation,
                    sidebarOpen,
                    title,
                    busy: isBusy || workspaceSelecting,
                    onNew: newThread,
                    onProject: showProject,
                    onChoose: () => void addProject(),
                    adding: projects.pending,
                    tools:
                      runnerReady && selectedWorkspace
                        ? {
                            active: !!studio.active,
                            due: studio.due,
                            open: () =>
                              studio.open(
                                studio.active
                                  ? undefined
                                  : { page: studio.due ? "tasks" : "terminal" },
                              ),
                          }
                        : undefined,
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
                {projects.inboxTarget &&
                  projects.inboxTarget.key === projects.active && (
                    <InboxFocus
                      key={JSON.stringify(projects.inboxTarget)}
                      projects={projects}
                      target={projects.inboxTarget}
                      c={conversation}
                      ready={
                        runnerReady &&
                        !conversationApi.replaying &&
                        !conversation.selectionBlocked
                      }
                      t={t}
                    />
                  )}
                {projects.visit &&
                  projects.visit.target.key === projects.active && (
                    <SearchLocation
                      key={JSON.stringify(projects.visit)}
                      projects={projects}
                      journey={projects.visit}
                      t={t}
                      conversation={conversation}
                      ready={
                        runnerReady &&
                        !conversationApi.replaying &&
                        !conversation.selectionBlocked
                      }
                      loadOlder={conversationApi.loadTranscriptOlder}
                    />
                  )}
                {(conversation.error ||
                  workspaceFailure ||
                  (conversationApi.historyScope && failure)) && (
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
                      materials={conversationApi.materials.items}
                      model={conversationApi.mainAgent}
                      providers={conversationApi.providers}
                      t={t}
                      disabled={isBusy || conversation.historyReadOnly}
                    />
                    {!unassociated && (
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
                    )}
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
                    {conversation.selectionBlocked &&
                      conversation.sessionId && (
                        <Button
                          type="button"
                          disabled={
                            !runnerReady || isBusy || workspaceSelecting
                          }
                          onClick={() =>
                            void openSession(conversation.sessionId!)
                          }
                        >
                          {t("historyRetryOpen")}
                        </Button>
                      )}
                  </div>
                )}
                {conversationApi.resume.failed && (
                  <div className="history-readonly-notice" role="status">
                    {t("resumeNotSaved")}
                  </div>
                )}
                <ReadingContext
                  value={
                    settingsOpen ||
                    palette ||
                    !!projects.visit ||
                    conversationApi.replaying
                      ? undefined
                      : conversationApi.resume.reading
                  }
                >
                  <ConversationView
                    actions={{
                      ...conversationApi.deskControl,
                      bookmarks,
                      tools: studio.open,
                      parent: branchOrigin(
                        projects,
                        conversation,
                        conversationApi.deskControl.snapshot?.parent,
                        () => {
                          setSearchQuery("");
                          setSearchOpen(false);
                        },
                      ),
                      reviewGroup: conversation.sessionId,
                      review: (turn, file) =>
                        conversation.sessionId
                          ? review({ scope: reviewScope, turn, file })
                          : pickTree(true),
                    }}
                    onSetup={onSetup}
                    progressFailed={progressFailed}
                    onOpenAgent={(item) => monitor.current?.open(item)}
                    commandDialog={commandDialog}
                    canCompact={conversationApi.canCompact}
                    onExecutorChange={conversationApi.onExecutorChange}
                    outbox={conversationApi.outbox}
                    materials={conversationApi.materials}
                    chatPermission={conversationApi.chatPermission}
                    main={conversationApi.mainAgent.selected}
                    policy={conversationApi.policy}
                    profile={conversationApi.profile}
                    onWorkspace={() => void chooseProject()}
                    onStartUnassociated={() => void startUnassociated()}
                    unassociated={unassociated}
                    onContext={() => setPanel("context")}
                    onCommandPanel={setPanel}
                    providers={
                      conversationApi.providerBusy
                        ? undefined
                        : conversationApi.providers
                    }
                    routingError={conversationApi.providerError}
                    onManageProviders={() => setSettings("providers")}
                    onBrowseModels={conversationApi.loadNativeModels}
                    exportReport={conversationApi.exportReport}
                    onTreeStep={
                      selectedWorkspace &&
                      projects.startTree &&
                      !conversation.historyReadOnly
                        ? pickTree
                        : undefined
                    }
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
                        await sendTurn(
                          text,
                          selection,
                          executor,
                          secondExecutor,
                        );
                      },
                      models: conversationApi.catalog,
                      threadModel: conversationApi.threadModel,
                      runtimeStatus: conversationApi.runtimeStatus,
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
                </ReadingContext>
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
                {studio.active && selectedWorkspace && !settingsOpen && (
                  <Studio
                    key={JSON.stringify([
                      reviewScope,
                      studio.active.page,
                      studio.active.source?.anchor,
                      studio.active.command,
                      studio.active.file,
                      studio.active.product,
                    ])}
                    api={conversationApi}
                    projects={projects}
                    control={studio}
                    target={studio.active}
                    t={t}
                    review={() => review({ scope: reviewScope })}
                    manage={setSettings}
                  />
                )}
              </div>
              {runnerReady &&
                selectedWorkspace &&
                canPickTree(
                  t,
                  pickingTree,
                  conversation,
                  conversationApi.isBusy,
                ) &&
                projects.startTree && (
                  <TreePicker
                    key={selectedWorkspace}
                    t={t}
                    step={
                      typeof pickingTree === "boolean" ? undefined : pickingTree
                    }
                    start={projects.startTree}
                    path={selectedWorkspace}
                    call={conversationApi.workspaceDesk}
                    hasDraft={
                      !!draft || !!conversationApi.materials.items.length
                    }
                    close={() => pickTree(false)}
                  />
                )}
              {runnerReady &&
                selectedWorkspace &&
                reviewOpen &&
                reviewOpen.scope === reviewScope && (
                  <ReviewPanel
                    editor={studio.editor}
                    key={JSON.stringify(reviewOpen)}
                    thread={conversation.threadId}
                    initialTurn={reviewOpen.turn}
                    initialFile={reviewOpen.file}
                    group={conversation.sessionId}
                    reports={conversation.implementations}
                    turn={
                      reviewOpen.turn ?? conversation.turnTimings.at(-1)?.turnId
                    }
                    path={selectedWorkspace}
                    call={conversationApi.deskControl.call}
                    t={t}
                    busy={isBusy || workspaceSelecting}
                    materials={conversationApi.materials}
                    openTree={(path) => {
                      review(false);
                      void projects.openTree?.(path);
                    }}
                    close={() => review(false)}
                  />
                )}
              <ActivityDrawer
                project={workspace}
                stats={conversationApi.deskControl.snapshot?.stats}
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
                  projects,
                  resources: {
                    status: conversationApi.runtimeStatus,
                    control: conversationApi.controlResource,
                    call: selectedWorkspace
                      ? conversationApi.deskControl.call
                      : undefined,
                  },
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
        </SourceContext>
      </DeskContext>
    </PreferencesContext>
  );
}
