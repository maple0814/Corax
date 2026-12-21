import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement } from "react";
import { CoraxRunnerClient, type CoraxEvent, type RunnerState } from "../runner/client.js";
import { defaultLanguage, languageLabel, translate, type Language, type TranslationKey } from "../i18n/index.js";

type Message = { id: string; role: "user" | "assistant" | "system"; text: string; streaming?: boolean };
type Activity = { id: string; label: string; detail: string; time: string };

const starterPromptKeys: TranslationKey[] = ["summarizeWorkspace", "findImprovement", "explainRunning"];

function formatTime(value: string, language: Language): string {
  return new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit" }).format(new Date(value));
}

function eventText(event: CoraxEvent): string {
  return event.type === "message.delta" && typeof event.payload.delta === "string" ? event.payload.delta : "";
}

function App(): ReactElement {
  const runner = useMemo(() => new CoraxRunnerClient(), []);
  const [language, setLanguage] = useState<Language>(defaultLanguage);
  const languageRef = useRef<Language>(language);
  const t = useCallback((key: TranslationKey): string => translate(language, key), [language]);
  const [runnerState, setRunnerState] = useState<RunnerState>("connecting");
  const [runnerDetail, setRunnerDetail] = useState(t("startingLocalBridge"));
  const [workspace, setWorkspace] = useState("local workspace");
  const [sessionId, setSessionId] = useState<string>();
  const [threadId, setThreadId] = useState<string>();
  const [turnId, setTurnId] = useState<string>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [sidebarOpen, setSidebarOpen] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { document.documentElement.lang = language; }, [language]);
  useEffect(() => { languageRef.current = language; }, [language]);
  useEffect(() => {
    if (runnerState === "ready") setRunnerDetail(t("localBridgeConnected"));
    else if (runnerState === "connecting") setRunnerDetail(t("startingLocalBridge"));
    else if (runnerState === "disconnected") setRunnerDetail(t("localBridgeUnavailable"));
  }, [language, runnerState, t]);

  const addActivity = useCallback((label: string, detail: string, occurredAt = new Date().toISOString()) => {
    setActivities((current) => [{ id: crypto.randomUUID(), label, detail, time: formatTime(occurredAt, languageRef.current) }, ...current].slice(0, 8));
  }, []);

  const handleEvent = useCallback((event: CoraxEvent) => {
    const currentText = (key: TranslationKey): string => translate(languageRef.current, key);
    setSessionId((current) => current ?? event.sessionId);
    if (event.threadId) setThreadId(event.threadId);
    if (event.turnId) setTurnId(event.turnId);
    if (event.type === "session.started") { addActivity(currentText("threadOpened"), currentText("codexReadyForTurn"), event.occurredAt); return; }
    if (event.type === "turn.started") { setBusy(true); addActivity(currentText("turnStarted"), currentText("workingInWorkspace"), event.occurredAt); return; }
    if (event.type === "message.delta") {
      const delta = eventText(event);
      setMessages((current) => { const last = current.at(-1); if (last?.role === "assistant" && last.streaming) return [...current.slice(0, -1), { ...last, text: last.text + delta }]; return [...current, { id: event.itemId ?? crypto.randomUUID(), role: "assistant", text: delta, streaming: true }]; });
      return;
    }
    if (event.type === "turn.interrupt_requested") { addActivity(currentText("stopRequested"), currentText("waitingForCodex"), event.occurredAt); return; }
    if (event.type === "turn.interrupted") { setBusy(false); setTurnId(undefined); setMessages((current) => current.map((message) => ({ ...message, streaming: false }))); addActivity(currentText("turnStopped"), currentText("interruptionConfirmed"), event.occurredAt); return; }
    if (event.type === "turn.completed") { setBusy(false); setTurnId(undefined); setMessages((current) => current.map((message) => ({ ...message, streaming: false }))); addActivity(currentText("turnComplete"), currentText("responseReceived"), event.occurredAt); return; }
    if (event.type === "turn.failed" || event.type === "runner.error" || event.type === "runner.exited") {
      setBusy(false); setTurnId(undefined); setMessages((current) => current.map((message) => ({ ...message, streaming: false })));
      setError(typeof event.payload.message === "string" ? event.payload.message : currentText("invalidEvent"));
      addActivity(currentText("executionError"), currentText("seeMessageForDetails"), event.occurredAt);
      return;
    }
    if (event.type === "item.started" || event.type === "item.completed" || event.type === "codex.notification") addActivity(event.type.replaceAll(".", " "), currentText("codexActivity"), event.occurredAt);
  }, [addActivity]);

  useEffect(() => {
    runner.onEvent(handleEvent);
    runner.onState((state, detail) => {
      setRunnerState(state);
      setRunnerDetail(detail ?? translate(languageRef.current, state === "ready" ? "localBridgeConnected" : "localBridgeUnavailable"));
      if (state === "error" || state === "disconnected") setBusy(false);
    });
    void runner.connect().then(() => { if (runner.workspace) setWorkspace(runner.workspace); }).catch((connectError: unknown) => {
      const message = connectError instanceof Error ? connectError.message : translate(languageRef.current, "couldNotConnect");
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

  const createSession = useCallback(async (): Promise<string | undefined> => {
    const result = await runner.command({ type: "session.create" });
    if (!result.ok || typeof result.sessionId !== "string") throw new Error(typeof (result.error as { message?: unknown } | undefined)?.message === "string" ? (result.error as { message: string }).message : t("commandFailed"));
    setSessionId(result.sessionId);
    if (typeof result.threadId === "string") setThreadId(result.threadId);
    return result.sessionId;
  }, [runner, t]);

  const sendTurn = useCallback(async (text: string): Promise<void> => {
    if (!text.trim() || busy) return;
    setError(undefined); setMessages((current) => [...current, { id: crypto.randomUUID(), role: "user", text: text.trim() }]); setDraft(""); setBusy(true);
    try {
      const activeSessionId = sessionId ?? await createSession();
      if (!activeSessionId) throw new Error(t("noSession"));
      const result = await runner.command({ type: "turn.send", sessionId: activeSessionId, text: text.trim() });
      if (!result.ok) throw new Error(typeof (result.error as { message?: unknown } | undefined)?.message === "string" ? (result.error as { message: string }).message : t("codexRejectedTurn"));
      if (typeof result.turnId === "string") setTurnId(result.turnId);
    } catch (sendError: unknown) { setBusy(false); setError(sendError instanceof Error ? sendError.message : t("couldNotSend")); }
  }, [busy, createSession, runner, sessionId, t]);

  const stopTurn = useCallback(async (): Promise<void> => {
    if (!sessionId || !turnId) return;
    try {
      const result = await runner.command({ type: "turn.interrupt", sessionId });
      if (!result.ok) throw new Error(typeof (result.error as { message?: unknown } | undefined)?.message === "string" ? (result.error as { message: string }).message : t("codexDidNotAcceptStop"));
    } catch (stopError: unknown) { setError(stopError instanceof Error ? stopError.message : t("couldNotStop")); }
  }, [runner, sessionId, t, turnId]);

  const reconnect = useCallback(() => { setError(undefined); void runner.connect().catch((connectError: unknown) => setError(connectError instanceof Error ? connectError.message : t("couldNotReconnect"))); }, [runner, t]);
  const newConversation = useCallback(async (): Promise<void> => {
    if (sessionId) { try { await runner.command({ type: "session.close", sessionId }); } catch { /* Runner may already be offline. */ } }
    setSessionId(undefined); setThreadId(undefined); setTurnId(undefined); setMessages([]); setActivities([]); setError(undefined); setBusy(false);
  }, [runner, sessionId]);

  const toggleLanguage = (): void => setLanguage((current) => current === "zh-CN" ? "en-US" : "zh-CN");
  const submit = (event: FormEvent<HTMLFormElement>): void => { event.preventDefault(); void sendTurn(draft); };
  const statusLabel = runnerState === "ready" ? (busy ? t("working") : t("ready")) : runnerState === "connecting" ? t("connecting") : runnerState === "error" ? t("attention") : t("offline");
  const statusClass = runnerState === "ready" ? (busy ? "is-working" : "is-ready") : runnerState === "connecting" ? "is-connecting" : "is-error";

  return (
    <main className={`workspace-shell ${sidebarOpen ? "" : "is-sidebar-collapsed"}`}>
      <a className="skip-link" href="#conversation">{t("skipToConversation")}</a>
      <aside id="thread-navigation" className={`thread-rail ${sidebarOpen ? "" : "is-collapsed"}`} aria-label={t("navigation")}>
        <div className="rail-header"><div className="brand-mark" aria-hidden="true">C</div>{sidebarOpen && <div><div className="brand-name">Corax</div><div className="brand-version">0.1 · local</div></div>}<button className="icon-button rail-toggle" type="button" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? t("collapseSidebar") : t("expandSidebar")} title={sidebarOpen ? t("collapseSidebar") : t("expandSidebar")}>↔</button></div>
        {sidebarOpen && <><button className="new-thread" type="button" onClick={() => void newConversation()} disabled={busy}>＋ {t("newConversation")}</button><div className="rail-label">{t("workspace")}</div><div className="workspace-row"><span className="workspace-icon">⌂</span><span className="workspace-name" title={workspace}>{workspace.split("/").at(-1) ?? workspace}</span><span className="workspace-dot" aria-hidden="true" /></div><div className="rail-label rail-label-spaced">{t("today")}</div><div className="thread-row is-selected"><span className="thread-status" aria-hidden="true" /><span className="thread-copy"><strong>{sessionId ? t("currentCodexThread") : t("newCodexThread")}</strong><small>{sessionId ? t("activeWorkspace") : t("readyToStart")}</small></span></div></>}
        <div className="rail-footer">{sidebarOpen && <><span className="footer-kicker">{t("devIsolated")}</span><span className="footer-copy">{t("noGlobalWrites")}</span></>}</div>
      </aside>

      <section className="conversation" id="conversation">
        <header className="conversation-header"><div className="conversation-title"><button className="mobile-menu-button" type="button" onClick={() => setSidebarOpen((open) => !open)} aria-label={sidebarOpen ? t("closeNavigation") : t("openNavigation")} aria-expanded={sidebarOpen} aria-controls="thread-navigation">☰</button><div className="conversation-title-copy"><span className="title-kicker">{t("conversation")}</span><h1>{sessionId ? t("codexWorkspace") : t("newConversation")}</h1></div></div><div className="header-actions"><div className={`connection-state ${statusClass}`} role="status" title={runnerDetail}><span className="status-pip" aria-hidden="true" /><span>{statusLabel}</span></div><button className="language-button" type="button" onClick={toggleLanguage} aria-label={language === "zh-CN" ? "Switch to English" : "切换到中文"} title={language === "zh-CN" ? "Switch to English" : "切换到中文"}>{languageLabel(language)}</button><button className="header-button" type="button" onClick={reconnect}>{t("reconnect")}</button></div></header>
        <div className="workspace-context"><span className="context-key">{t("workspaceContext")}</span><code>{workspace}</code><span className="context-separator">·</span><span className="context-value">{t("codexReadOnly")}</span></div>
        {error && <div className="error-banner" role="alert"><span className="error-icon">!</span><span>{error}</span><button type="button" className="dismiss-button" onClick={() => setError(undefined)} aria-label={t("dismissError")}>×</button></div>}
        <div className="transcript">{messages.length === 0 ? <div className="empty-state"><div className="empty-glyph" aria-hidden="true">◌</div><h2>{t("startWithWorkspace")}</h2><p>{t("emptyDescription")}</p><div className="starter-list">{starterPromptKeys.map((promptKey) => <button key={promptKey} className="starter" type="button" onClick={() => void sendTurn(t(promptKey))} disabled={runnerState !== "ready" || busy}><span>{t(promptKey)}</span><span aria-hidden="true">↗</span></button>)}</div></div> : <div className="message-stack">{messages.map((message) => <article key={message.id} className={`message message-${message.role}`}><div className="message-meta"><span>{message.role === "user" ? t("you") : message.role === "assistant" ? t("codex") : t("corax")}</span>{message.streaming && <span className="streaming-label">{t("streaming")}</span>}</div><div className="message-body" aria-live={message.streaming ? "polite" : undefined}>{message.text || <span className="cursor-block" aria-label={t("working")} />}</div></article>)}</div>}</div>
        <div className="composer-wrap"><form className="composer" onSubmit={submit}><textarea ref={composerRef} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void sendTurn(draft); } }} placeholder={runnerState === "ready" ? t("messagePlaceholderReady") : t("messagePlaceholderConnecting")} disabled={runnerState !== "ready" || busy} aria-label={t("messageCodex")} rows={1} /><div className="composer-footer"><span className="composer-hint">{t("composerHint")}</span>{busy ? <button className="send-button stop-button" type="button" onClick={() => void stopTurn()}><span className="stop-square" aria-hidden="true" /> {t("stop")}</button> : <button className="send-button" type="submit" disabled={runnerState !== "ready" || !draft.trim()}><span>{t("send")}</span><span aria-hidden="true">↗</span></button>}</div></form></div>
      </section>

      <aside className="activity-rail" aria-label={t("activity")}><div className="activity-header"><div><span className="title-kicker">{t("liveTrace")}</span><h2>{t("activity")}</h2></div><span className="activity-count">{activities.length.toString().padStart(2, "0")}</span></div><div className="activity-list">{activities.length === 0 ? <div className="activity-empty"><span className="activity-empty-mark">·</span><p>{t("activityEmpty")}</p></div> : activities.map((activity) => <div className="activity-item" key={activity.id}><span className="activity-line" aria-hidden="true" /><div><div className="activity-label">{activity.label}</div><div className="activity-detail">{activity.detail}</div><time>{activity.time}</time></div></div>)}</div><div className="activity-footer"><span className="footer-kicker">{t("process")}</span><span className="footer-copy">{t("runnerSupervised")}</span></div></aside>
    </main>
  );
}

export { App };
