import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
} from "react";
import { useConversation } from "./use-conversation.js";
import { defaultLanguage, translate, type Language } from "../i18n/index.js";
import { ActivityDrawer } from "../components/ActivityDrawer.js";
import { ConversationView } from "../components/ConversationView.js";
import { Icon } from "../components/Icon.js";
import { SettingsPage } from "../components/SettingsPage.js";
import { Sidebar } from "../components/Sidebar.js";
import { WorkspaceHeader } from "../components/WorkspaceHeader.js";
import { connectionInfo, workspaceInfo, type Theme } from "./workbench.js";

function systemTheme(): "light" | "dark" {
  return typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: light)").matches
    ? "light"
    : "dark";
}

const compactNavigationQuery = "(max-width: 899px)";

function compactNavigation(): boolean {
  return typeof window !== "undefined" && window.innerWidth <= 899;
}

function App(): ReactElement {
  const [language, setLanguageState] = useState<Language>(defaultLanguage);
  const [theme, setTheme] = useState<Theme>("system");
  const [systemAppearance, setSystemAppearance] = useState<"light" | "dark">(
    systemTheme,
  );
  const [isCompact, setIsCompact] = useState(compactNavigation);
  const [sidebarOpen, setSidebarOpen] = useState(() => !compactNavigation());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const setLanguage = useCallback((value: Language): void => {
    setLanguageState(value);
  }, []);
  const t = useCallback(
    (key: Parameters<typeof translate>[1]) => translate(language, key),
    [language],
  );
  const conversationApi = useConversation();
  const {
    runnerState,
    failure,
    workspaceFailure,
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
    reconnect,
    selectWorkspace,
    newConversation,
  } = conversationApi;
  const workspace = useMemo(
    () =>
      selectedWorkspace
        ? workspaceInfo(selectedWorkspace, codexVersion, gitBranch)
        : undefined,
    [codexVersion, gitBranch, selectedWorkspace],
  );
  const connection = connectionInfo(runnerState, conversation);
  const runnerReady = runnerState === "ready" && Boolean(workspace);
  const resolvedTheme = theme === "system" ? systemAppearance : theme;
  const closeSidebar = useCallback((): void => {
    setSidebarOpen(false);
    if (isCompact)
      requestAnimationFrame(() =>
        document
          .querySelector<HTMLButtonElement>(".mobile-nav-button")
          ?.focus(),
      );
  }, [isCompact]);
  const toggleSidebar = useCallback((): void => {
    setSidebarOpen((value) => {
      if (value && isCompact)
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLButtonElement>(".mobile-nav-button")
            ?.focus(),
        );
      return !value;
    });
  }, [isCompact]);
  const showSearch = useCallback((): void => {
    setSearchOpen(true);
    if (isCompact) setSidebarOpen(false);
  }, [isCompact]);
  const newThread = useCallback((): void => {
    if (isBusy) return;
    setSearchOpen(false);
    setSearchQuery("");
    if (isCompact) setSidebarOpen(false);
    void newConversation();
  }, [isBusy, isCompact, newConversation]);
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.theme = resolvedTheme;
  }, [language, resolvedTheme]);
  useEffect(() => {
    const query = window.matchMedia(compactNavigationQuery);
    const updateCompactNavigation = (): void => {
      const isCompactNavigation = window.innerWidth <= 899;
      setIsCompact(isCompactNavigation);
      if (isCompactNavigation) {
        setSidebarOpen(false);
        requestAnimationFrame(() =>
          document
            .querySelector<HTMLButtonElement>(".mobile-nav-button")
            ?.focus(),
        );
      }
    };
    updateCompactNavigation();
    query.addEventListener("change", updateCompactNavigation);
    window.addEventListener("resize", updateCompactNavigation);
    const resizeObserver = new ResizeObserver(updateCompactNavigation);
    resizeObserver.observe(document.documentElement);
    return () => {
      query.removeEventListener("change", updateCompactNavigation);
      window.removeEventListener("resize", updateCompactNavigation);
      resizeObserver.disconnect();
    };
  }, []);
  useEffect(() => {
    const query = window.matchMedia("(prefers-color-scheme: light)");
    const updateSystemAppearance = (): void =>
      setSystemAppearance(query.matches ? "light" : "dark");
    updateSystemAppearance();
    query.addEventListener("change", updateSystemAppearance);
    return () => query.removeEventListener("change", updateSystemAppearance);
  }, []);
  useEffect(() => {
    if (settingsOpen) setPromptOpen(false);
  }, [settingsOpen]);
  useEffect(() => {
    if (!isCompact || !sidebarOpen) return;
    document.querySelector<HTMLElement>("#thread-navigation button")?.focus();
    const closeOnEscape = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      closeSidebar();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [closeSidebar, isCompact, sidebarOpen]);
  useEffect(() => {
    const onShortcut = (event: KeyboardEvent): void => {
      if ((!event.metaKey && !event.ctrlKey) || event.altKey || settingsOpen)
        return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        newThread();
      } else if (key === "f") {
        event.preventDefault();
        showSearch();
      }
    };
    window.addEventListener("keydown", onShortcut);
    return () => window.removeEventListener("keydown", onShortcut);
  }, [newThread, settingsOpen, showSearch]);
  useEffect(() => {
    if (!promptOpen && !searchOpen) return;
    const closeOverlay = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      if (promptOpen) setPromptOpen(false);
      else setSearchOpen(false);
    };
    window.addEventListener("keydown", closeOverlay);
    return () => window.removeEventListener("keydown", closeOverlay);
  }, [promptOpen, searchOpen]);
  return (
    <div
      className={`corax-shell theme-${resolvedTheme} ${sidebarOpen ? "sidebar-open" : "sidebar-closed"}`}
    >
      <a className="skip-link" href="#conversation">
        {t("skipToConversation")}
      </a>
      <Sidebar
        key={selectedWorkspace}
        {...{
          t,
          language,
          theme,
          setTheme: (value: Theme) => setTheme(value),
          workspace,
          conversation,
          sessions,
          open: sidebarOpen,
          onToggle: toggleSidebar,
          onNew: newThread,
          onSelectSession: (sessionId: string) => void openSession(sessionId),
          onSearch: showSearch,
          compact: isCompact,
          onSettings: () => setSettingsOpen(true),
          onSelectWorkspace: () => void selectWorkspace(),
          workspaceSelecting,
          busy: isBusy || workspaceSelecting || runnerState === "connecting",
        }}
      />
      {isCompact && sidebarOpen && (
        <button
          className="sidebar-backdrop"
          type="button"
          onClick={closeSidebar}
          aria-label={t("closeNavigation")}
        />
      )}
      <main
        className={`corax-main ${settingsOpen ? "is-settings" : ""}`}
        id="conversation"
        tabIndex={-1}
      >
        {settingsOpen ? (
          <SettingsPage
            {...{
              t,
              language,
              setLanguage,
              theme,
              setTheme,
              onBack: () => setSettingsOpen(false),
              models,
              executor: conversationApi.executor,
              setExecutor: conversationApi.setExecutor,
              apiEnabled: conversationApi.apiEnabled,
              extension: runnerReady ? conversationApi.extension : undefined,
              memory: runnerReady ? conversationApi.memory : undefined,
              sessionId: conversation.sessionId,
              backup: runnerReady ? conversationApi.backupHistory : undefined,
              codexVersion,
            }}
          />
        ) : (
          <>
            <WorkspaceHeader
              {...{
                t,
                language,
                theme,
                setTheme: (value: Theme) => setTheme(value),
                workspace,
                connection,
                conversation,
                sidebarOpen,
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
                <button
                  type="button"
                  onClick={() => {
                    dismissFailure();
                    dispatch({ type: "clear_error" });
                  }}
                  aria-label={t("dismissError")}
                >
                  <Icon name="close" size={15} />
                </button>
              </div>
            )}
            {conversation.historyReadOnly && (
              <div className="history-readonly-notice" role="status">
                {t("historyReadOnlyNotice")}
              </div>
            )}
            <ConversationView
              exportReport={conversationApi.exportReport}
              reviewPlan={conversationApi.reviewPlan}
              {...{
                t,
                language,
                theme,
                setTheme: (value: Theme) => setTheme(value),
                setLanguage,
                conversation,
                workspace,
                runnerReady: runnerReady && !conversation.historyReadOnly,
                busy: isBusy || workspaceSelecting,
                canStop,
                draft,
                setDraft,
                sendTurn,
                models,
                modelSelection,
                setModelSelection,
                stopTurn,
                respondToApproval,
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
            <ActivityDrawer
              {...{
                t,
                language,
                conversation,
              }}
            />
            {promptOpen && (
              <div
                className="prompt-popover"
                id="quick-prompts"
                role="dialog"
                aria-label={t("prompts")}
              >
                <div className="prompt-popover-heading">
                  <span>{t("prompts")}</span>
                  <button
                    type="button"
                    onClick={() => setPromptOpen(false)}
                    aria-label={t("close")}
                  >
                    <Icon name="close" size={15} />
                  </button>
                </div>
                {(
                  [
                    "summarizeWorkspace",
                    "findImprovement",
                    "explainRunning",
                  ] as const
                ).map((key) => (
                  <button
                    type="button"
                    key={key}
                    disabled={!runnerReady || isBusy || workspaceSelecting}
                    onClick={() => {
                      setPromptOpen(false);
                      void sendTurn(t(key));
                    }}
                  >
                    {t(key)}
                    <Icon name="right" size={14} />
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
export { App };
