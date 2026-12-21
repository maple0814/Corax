import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
} from "react";
import { type CoraxCommand, type CoraxEvent } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type RunnerCommandType,
} from "./conversation-reducer.js";
import { CoraxRunnerClient, type RunnerState } from "../runner/client.js";
import {
  defaultLanguage,
  languageLabel,
  translate,
  type Language,
  type TranslationKey,
} from "../i18n/index.js";

const starterPromptKeys: TranslationKey[] = [
  "summarizeWorkspace",
  "findImprovement",
  "explainRunning",
];

function formatTime(value: string, language: Language): string {
  return new Intl.DateTimeFormat(language, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function App(): ReactElement {
  const runner = useMemo(() => new CoraxRunnerClient(), []);
  const [language, setLanguage] = useState<Language>(defaultLanguage);
  const languageRef = useRef<Language>(language);
  const t = useCallback(
    (key: TranslationKey): string => translate(language, key),
    [language],
  );
  const [conversation, dispatch] = useReducer(
    conversationReducer,
    initialConversationState,
  );
  const [runnerState, setRunnerState] = useState<RunnerState>("connecting");
  const [runnerDetail, setRunnerDetail] = useState(t("startingLocalBridge"));
  const [workspace, setWorkspace] = useState("local workspace");
  const { sessionId, turnId, messages, activities } = conversation;
  const isBusy =
    conversation.sessionCreationUnknown ||
    ["starting", "running", "interrupt_requested", "start_unknown"].includes(
      conversation.turnStatus,
    );
  const canStop =
    Boolean(turnId) &&
    (conversation.turnStatus === "running" ||
      conversation.turnStatus === "interrupt_requested");
  const [draft, setDraft] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(min-width: 768px)").matches,
  );
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const sendInFlightRef = useRef(false);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);
  useEffect(() => {
    if (runnerState === "ready") setRunnerDetail(t("localBridgeConnected"));
    else if (runnerState === "connecting")
      setRunnerDetail(t("startingLocalBridge"));
    else if (runnerState === "disconnected")
      setRunnerDetail(t("localBridgeUnavailable"));
  }, [language, runnerState, t]);

  const handleEvent = useCallback(
    (event: CoraxEvent) => dispatch({ type: "runner_event", event }),
    [],
  );

  useEffect(() => {
    runner.onEvent(handleEvent);
    runner.onState((state, detail) => {
      setRunnerState(state);
      setRunnerDetail(
        detail ??
          translate(
            languageRef.current,
            state === "ready"
              ? "localBridgeConnected"
              : "localBridgeUnavailable",
          ),
      );
    });
    void runner
      .connect()
      .then(() => {
        if (runner.workspace) setWorkspace(runner.workspace);
      })
      .catch((connectError: unknown) => {
        const message =
          connectError instanceof Error
            ? connectError.message
            : translate(languageRef.current, "couldNotConnect");
        setRunnerState("error");
        setRunnerDetail(message);
      });
    return () => runner.disconnect();
  }, [handleEvent, runner]);

  useEffect(() => {
    const breakpoint = window.matchMedia("(min-width: 768px)");
    const syncNavigation = (): void => setSidebarOpen(breakpoint.matches);
    breakpoint.addEventListener("change", syncNavigation);
    return () => breakpoint.removeEventListener("change", syncNavigation);
  }, []);

  const invokeCommand = useCallback(
    async (commandType: RunnerCommandType, command: CoraxCommand) => {
      try {
        const result = await runner.command(command);
        dispatch({ type: "command_result", commandType, result });
        return result;
      } catch (error) {
        dispatch({
          type: "command_transport_failed",
          commandType,
          message: error instanceof Error ? error.message : t("commandFailed"),
        });
        return undefined;
      }
    },
    [runner, t],
  );

  const createSession = useCallback(async (): Promise<string | undefined> => {
    const result = await invokeCommand("session.create", {
      type: "session.create",
    });
    return result?.ok && typeof result.sessionId === "string"
      ? result.sessionId
      : undefined;
  }, [invokeCommand]);

  const sendTurn = useCallback(
    async (text: string): Promise<void> => {
      if (!text.trim() || isBusy || sendInFlightRef.current) return;
      sendInFlightRef.current = true;
      const cleanText = text.trim();
      dispatch({
        type: "send_requested",
        message: { id: crypto.randomUUID(), role: "user", text: cleanText },
      });
      setDraft("");
      try {
        const activeSessionId = sessionId ?? (await createSession());
        if (!activeSessionId) return;
        await invokeCommand("turn.send", {
          type: "turn.send",
          sessionId: activeSessionId,
          text: cleanText,
        });
      } finally {
        sendInFlightRef.current = false;
      }
    },
    [createSession, invokeCommand, isBusy, sessionId],
  );

  const stopTurn = useCallback(async (): Promise<void> => {
    if (!sessionId || !turnId || !canStop) return;
    await invokeCommand("turn.interrupt", {
      type: "turn.interrupt",
      sessionId,
    });
  }, [canStop, invokeCommand, sessionId, turnId]);

  const reconnect = useCallback(() => {
    dispatch({ type: "clear_error" });
    void runner.connect().catch((connectError: unknown) =>
      dispatch({
        type: "command_transport_failed",
        commandType: "turn.send",
        message:
          connectError instanceof Error
            ? connectError.message
            : t("couldNotReconnect"),
      }),
    );
  }, [runner, t]);
  const newConversation = useCallback(async (): Promise<void> => {
    if (isBusy) return;
    if (sessionId) {
      const result = await invokeCommand("session.close", {
        type: "session.close",
        sessionId,
      });
      if (!result?.ok) return;
    } else {
      dispatch({ type: "reset" });
    }
  }, [invokeCommand, isBusy, sessionId]);

  const toggleLanguage = (): void =>
    setLanguage((current) => (current === "zh-CN" ? "en-US" : "zh-CN"));
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void sendTurn(draft);
  };
  const statusLabel =
    runnerState === "ready"
      ? conversation.turnStatus === "start_unknown" ||
        conversation.sessionCreationUnknown
        ? t("attention")
        : isBusy
          ? t("working")
          : t("ready")
      : runnerState === "connecting"
        ? t("connecting")
        : runnerState === "error"
          ? t("attention")
          : t("offline");
  const statusClass =
    runnerState === "ready"
      ? conversation.turnStatus === "start_unknown" ||
        conversation.sessionCreationUnknown
        ? "is-error"
        : isBusy
          ? "is-working"
          : "is-ready"
      : runnerState === "connecting"
        ? "is-connecting"
        : "is-error";

  return (
    <main
      className={`workspace-shell ${sidebarOpen ? "" : "is-sidebar-collapsed"}`}
    >
      <a className="skip-link" href="#conversation">
        {t("skipToConversation")}
      </a>
      <aside
        id="thread-navigation"
        className={`thread-rail ${sidebarOpen ? "" : "is-collapsed"}`}
        aria-label={t("navigation")}
      >
        <div className="rail-header">
          <div className="brand-mark" aria-hidden="true">
            C
          </div>
          {sidebarOpen && (
            <div>
              <div className="brand-name">Corax</div>
              <div className="brand-version">0.1 · local</div>
            </div>
          )}
          <button
            className="icon-button rail-toggle"
            type="button"
            onClick={() => setSidebarOpen((open) => !open)}
            aria-label={sidebarOpen ? t("collapseSidebar") : t("expandSidebar")}
            title={sidebarOpen ? t("collapseSidebar") : t("expandSidebar")}
          >
            ↔
          </button>
        </div>
        {sidebarOpen && (
          <>
            <button
              className="new-thread"
              type="button"
              onClick={() => void newConversation()}
              disabled={isBusy}
            >
              ＋ {t("newConversation")}
            </button>
            <div className="rail-label">{t("workspace")}</div>
            <div className="workspace-row">
              <span className="workspace-icon">⌂</span>
              <span className="workspace-name" title={workspace}>
                {workspace.split("/").at(-1) ?? workspace}
              </span>
              <span className="workspace-dot" aria-hidden="true" />
            </div>
            <div className="rail-label rail-label-spaced">{t("today")}</div>
            <div className="thread-row is-selected">
              <span className="thread-status" aria-hidden="true" />
              <span className="thread-copy">
                <strong>
                  {sessionId ? t("currentCodexThread") : t("newCodexThread")}
                </strong>
                <small>
                  {sessionId ? t("activeWorkspace") : t("readyToStart")}
                </small>
              </span>
            </div>
          </>
        )}
        <div className="rail-footer">
          {sidebarOpen && (
            <>
              <span className="footer-kicker">{t("devIsolated")}</span>
              <span className="footer-copy">{t("noGlobalWrites")}</span>
            </>
          )}
        </div>
      </aside>

      <section className="conversation" id="conversation">
        <header className="conversation-header">
          <div className="conversation-title">
            <button
              className="mobile-menu-button"
              type="button"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-label={
                sidebarOpen ? t("closeNavigation") : t("openNavigation")
              }
              aria-expanded={sidebarOpen}
              aria-controls="thread-navigation"
            >
              ☰
            </button>
            <div className="conversation-title-copy">
              <span className="title-kicker">{t("conversation")}</span>
              <h1>{sessionId ? t("codexWorkspace") : t("newConversation")}</h1>
            </div>
          </div>
          <div className="header-actions">
            <div
              className={`connection-state ${statusClass}`}
              role="status"
              title={runnerDetail}
            >
              <span className="status-pip" aria-hidden="true" />
              <span>{statusLabel}</span>
            </div>
            <button
              className="language-button"
              type="button"
              onClick={toggleLanguage}
              aria-label={
                language === "zh-CN" ? "Switch to English" : "切换到中文"
              }
              title={language === "zh-CN" ? "Switch to English" : "切换到中文"}
            >
              {languageLabel(language)}
            </button>
            <button className="header-button" type="button" onClick={reconnect}>
              {t("reconnect")}
            </button>
          </div>
        </header>
        <div className="workspace-context">
          <span className="context-key">{t("workspaceContext")}</span>
          <code>{workspace}</code>
          <span className="context-separator">·</span>
          <span className="context-value">{t("codexReadOnly")}</span>
        </div>
        {conversation.error && (
          <div className="error-banner" role="alert">
            <span className="error-icon">!</span>
            <span>{conversation.error}</span>
            <button
              type="button"
              className="dismiss-button"
              onClick={() => dispatch({ type: "clear_error" })}
              aria-label={t("dismissError")}
            >
              ×
            </button>
          </div>
        )}
        <div className="transcript">
          {messages.length === 0 ? (
            <div className="empty-state">
              <div className="empty-glyph" aria-hidden="true">
                ◌
              </div>
              <h2>{t("startWithWorkspace")}</h2>
              <p>{t("emptyDescription")}</p>
              <div className="starter-list">
                {starterPromptKeys.map((promptKey) => (
                  <button
                    key={promptKey}
                    className="starter"
                    type="button"
                    onClick={() => void sendTurn(t(promptKey))}
                    disabled={runnerState !== "ready" || isBusy}
                  >
                    <span>{t(promptKey)}</span>
                    <span aria-hidden="true">↗</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="message-stack">
              {messages.map((message) => (
                <article
                  key={message.id}
                  className={`message message-${message.role}`}
                >
                  <div className="message-meta">
                    <span>
                      {message.role === "user"
                        ? t("you")
                        : message.role === "assistant"
                          ? t("codex")
                          : t("corax")}
                    </span>
                    {message.streaming && (
                      <span className="streaming-label">{t("streaming")}</span>
                    )}
                  </div>
                  <div
                    className="message-body"
                    aria-live={message.streaming ? "polite" : undefined}
                  >
                    {message.text || (
                      <span
                        className="cursor-block"
                        aria-label={t("working")}
                      />
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
        <div className="composer-wrap">
          <form className="composer" onSubmit={submit}>
            <textarea
              ref={composerRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  void sendTurn(draft);
                }
              }}
              placeholder={
                runnerState === "ready"
                  ? t("messagePlaceholderReady")
                  : t("messagePlaceholderConnecting")
              }
              disabled={runnerState !== "ready" || isBusy}
              aria-label={t("messageCodex")}
              rows={1}
            />
            <div className="composer-footer">
              <span className="composer-hint">{t("composerHint")}</span>
              {isBusy ? (
                <button
                  className="send-button stop-button"
                  type="button"
                  onClick={() => void stopTurn()}
                  disabled={!canStop}
                  aria-live="polite"
                >
                  <span className="stop-square" aria-hidden="true" />{" "}
                  {conversation.turnStatus === "interrupt_requested"
                    ? t("stopPending")
                    : conversation.turnStatus === "starting"
                      ? t("startingTurn")
                      : canStop
                        ? t("stop")
                        : t("turnStateUnknown")}
                </button>
              ) : (
                <button
                  className="send-button"
                  type="submit"
                  disabled={runnerState !== "ready" || !draft.trim()}
                >
                  <span>{t("send")}</span>
                  <span aria-hidden="true">↗</span>
                </button>
              )}
            </div>
          </form>
        </div>
      </section>

      <aside className="activity-rail" aria-label={t("activity")}>
        <div className="activity-header">
          <div>
            <span className="title-kicker">{t("liveTrace")}</span>
            <h2>{t("activity")}</h2>
          </div>
          <span className="activity-count">
            {activities.length.toString().padStart(2, "0")}
          </span>
        </div>
        <div className="activity-list">
          {activities.length === 0 ? (
            <div className="activity-empty">
              <span className="activity-empty-mark">·</span>
              <p>{t("activityEmpty")}</p>
            </div>
          ) : (
            activities.map((activity) => (
              <div className="activity-item" key={activity.id}>
                <span className="activity-line" aria-hidden="true" />
                <div>
                  <div className="activity-label">{t(activity.label)}</div>
                  <div className="activity-detail">{t(activity.detail)}</div>
                  <time dateTime={activity.occurredAt}>
                    {formatTime(activity.occurredAt, language)}
                  </time>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="activity-footer">
          <span className="footer-kicker">{t("process")}</span>
          <span className="footer-copy">{t("runnerSupervised")}</span>
        </div>
      </aside>
    </main>
  );
}

export { App };
