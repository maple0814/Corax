import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { useState, type ReactElement } from "react";
import { attention, visibleSessions } from "../features/desk/attention.js";
import { sessionLabel, type SessionRow } from "../app/session-labels.js";
import { MessageLookup, useMessageLookup } from "./MessageLookup.js";
import type { SearchMessages } from "../app/message-search.js";
import { historyFilter } from "../app/history-filter.js";
import { useHistoryNavigation } from "./use-history-navigation.js";
import { newestFirst } from "../app/history-pages.js";
import type { ConversationUiState } from "../app/conversation-state.js";
import {
  type Connection,
  type LocalizedView,
  type Workspace,
  type Localized,
} from "../app/workbench.js";
import { useTimestamp } from "../features/preferences/runtime.js";
import { PaneDivider, type PaneWidth } from "./PaneDivider.js";
import { composingKey } from "../features/preferences/keyboard.js";
import { Icon, BrandMark } from "./Icon.js";
import type { ProjectNavigation } from "../app/ProjectHost.js";
import { workspaceInfo } from "../app/workbench.js";
import { SessionActions } from "../features/sessions/SessionActions.js";
import type { ProviderSettings } from "@corax/protocol";

type SidebarProps = LocalizedView &
  PaneWidth & {
    workspace?: Workspace;
    conversation: ConversationUiState;
    providers?: ProviderSettings;
    sessions: SessionRow[];
    sessionPage?: {
      more: boolean;
      busy: boolean;
      failed: boolean;
      firstPageOnly: boolean;
    };
    onMoreSessions?: () => Promise<void>;
    onSearchMessages?: SearchMessages;
    connection: Connection;
    open: boolean;
    compact: boolean;
    onToggle: () => void;
    onNew: () => void;
    onSelectSession: (sessionId: string, threadId?: string) => void;
    onRenameSession?: (sessionId: string, title: string) => Promise<boolean>;
    sessionTitlesSupported?: boolean;
    onSettings: () => void;
    onProjectSettings: () => void;
    onSelectWorkspace: () => void;
    projects?: ProjectNavigation;
    onAddProject?: () => void;
    replaying?: boolean;
    busy: boolean;
  };

const statusKeys = {
  idle: "sessionIdle",
  starting: "turnStarting",
  start_unknown: "turnStateUnknown",
  running: "sessionRunning",
  interrupt_requested: "stopRequested",
  interrupted: "sessionInterrupted",
  failed: "sessionFailed",
  closed: "sessionClosed",
} as const;

export function SidebarTitle({
  t,
  onToggle,
}: Localized & { onToggle: () => void }) {
  return (
    <div className="sidebar-topbar" data-tauri-drag-region="">
      <BrandMark />
      <strong>Corax</strong>
      <Button
        type="button"
        className="sidebar-brand icon-button"
        onClick={onToggle}
        aria-label={t("collapseSidebar")}
        title={t("collapseSidebar")}
      >
        <Icon name="panel" />
      </Button>
    </div>
  );
}

function ThreadAge({
  date,
  t,
  language,
}: {
  date: string;
  t: Localized["t"];
  language: LocalizedView["language"];
}) {
  const delta = Math.max(0, (Date.now() - Date.parse(date)) / 60000);
  const [amount, unit] =
    delta < 60
      ? [Math.floor(delta), "minute"]
      : delta < 1440
        ? [Math.floor(delta / 60), "hour"]
        : [Math.floor(delta / 1440), "day"];
  const timestamp = useTimestamp();
  return (
    <time dateTime={date} title={timestamp(date, true)}>
      {delta < 1
        ? t("justNow")
        : new Intl.NumberFormat(language, {
            style: "unit",
            unit: String(unit),
            unitDisplay: "narrow",
          }).format(Number(amount))}
    </time>
  );
}

export function Sidebar({
  workspace,
  conversation,
  sessions,
  sessionPage,
  onMoreSessions,
  onSearchMessages,
  connection,
  open,
  compact,
  onToggle,
  onNew,
  onSelectSession,
  onRenameSession,
  sessionTitlesSupported,
  onSettings,
  onProjectSettings,
  onSelectWorkspace,
  projects,
  onAddProject,
  busy,
  width,
  setWidth,
  t,
  language,
}: SidebarProps): ReactElement {
  const [filter, setFilter] = useState("");
  const { query, matches } = historyFilter(filter, language);
  const lookup = useMessageLookup(
    filter,
    open ? workspace?.path : undefined,
    onSearchMessages,
  );
  const searching = !!lookup.state;
  const { search, navigate, remember } = useHistoryNavigation(
    query,
    open,
    !!sessionPage?.busy,
  );
  const clearFilter = () => {
    setFilter("");
    search.current?.focus();
  };
  const [expanded, setExpanded] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);
  const showList = !searching && (expanded || !!query);
  const rows = sessions
    .map((session) => ({
      session,
      title: sessionLabel(session, t),
      attention: attention(session, conversation),
    }))
    .sort((a, b) => newestFirst(a.session, b.session))
    .filter(({ title, session, attention: notice }) =>
      matches(session.number, () =>
        [
          workspace?.name,
          title,
          t(statusKeys[session.status]),
          session.status === "closed" ? t("doneThreads") : "",
          new Date(session.updatedAt).toLocaleDateString(language),
          notice && t(notice),
        ].join(" "),
      ),
    );
  const renderThread = ({
    session,
    title,
    attention: notice,
  }: (typeof rows)[number]) => {
    const selected = conversation.sessionId === session.id;
    return (
      <SessionActions
        key={session.id}
        enabled={!!onRenameSession && sessionTitlesSupported === true}
        title={session.title ?? title}
        onRename={(nextTitle) =>
          onRenameSession?.(session.id, nextTitle) ?? Promise.resolve(false)
        }
        t={t}
      >
        <Button
          className="thread-item"
          type="button"
          disabled={busy || selected}
          aria-current={selected ? "page" : undefined}
          onClick={() => onSelectSession(session.id)}
        >
          <span
            className="thread-status"
            data-state={session.status}
            title={t(statusKeys[session.status])}
          >
            <span className="sr-only">{t(statusKeys[session.status])}</span>
          </span>
          <strong title={title}>{title}</strong>
          {notice ? (
            <span
              className="thread-notice"
              data-urgent={notice !== "sessionRunning"}
              title={t(notice)}
            >
              {t(notice)}
            </span>
          ) : (
            <ThreadAge t={t} date={session.updatedAt} language={language} />
          )}
        </Button>
      </SessionActions>
    );
  };
  const { visibleRows, hiddenActivity, hiddenCurrent, hasOverflow } =
    visibleSessions(rows, conversation.sessionId, moreOpen);
  return (
    <nav
      onKeyDown={navigate}
      className={`app-sidebar ${open ? "is-open" : "is-closed"}`}
      id="thread-navigation"
      aria-label={t("navigation")}
      aria-hidden={!open}
      inert={!open}
    >
      <SidebarTitle t={t} onToggle={onToggle} />
      <div className="thread-tools">
        <div className="thread-filter">
          <Icon name="search" size={15} />
          <Input
            ref={search}
            className="history-filter"
            type="search"
            aria-label={t("filterHistory")}
            placeholder={t("searchThreads")}
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (composingKey(event.nativeEvent) || event.repeat) return;
              if (
                event.key === "Enter" &&
                !event.metaKey &&
                !event.ctrlKey &&
                !event.shiftKey &&
                !event.altKey &&
                lookup.valid &&
                onSearchMessages &&
                !busy
              ) {
                event.preventDefault();
                void lookup.run();
              }
              if (event.key === "Escape" && filter) {
                event.preventDefault();
                clearFilter();
              }
            }}
          />
          {filter && (
            <Button
              className="icon-button clear-thread-filter"
              type="button"
              onClick={clearFilter}
              title={t("clearThreadFilter")}
              aria-label={t("clearThreadFilter")}
            >
              <Icon name="close" size={14} />
            </Button>
          )}
        </div>
        <Button
          className="icon-button sidebar-new-thread"
          type="button"
          onClick={() => {
            setExpanded(true);
            setFilter("");
            onNew();
          }}
          disabled={busy || !workspace}
          aria-label={t("newConversation")}
          title={t("newConversation")}
        >
          <Icon name="compose" size={17} />
        </Button>
      </div>
      <div className="sidebar-threads">
        <div className="project-tools">
          <strong>{t("projects")}</strong>
          <div className="project-actions">
            {workspace && projects?.active === "main" && (
              <Button
                type="button"
                className="icon-button workspace-picker-button"
                disabled={busy || projects.pending}
                title={t("changeProject")}
                aria-label={t("changeProject")}
                onClick={onSelectWorkspace}
              >
                <Icon name="folder" size={15} />
              </Button>
            )}
            <Button
              className={
                workspace
                  ? "project-add"
                  : "workspace-picker-button project-add"
              }
              type="button"
              disabled={workspace ? projects?.pending : busy}
              onClick={onAddProject ?? onSelectWorkspace}
              title={t("addProject")}
              aria-label={t("addProject")}
            >
              <Icon name="plus" size={15} />
              {t("addProject")}
            </Button>
          </div>
        </div>
        {projects?.rows
          .filter((row) => row.key !== projects.active)
          .map((row) => (
            <div className="project-heading" key={row.key}>
              <Button
                type="button"
                className="project-row project-inactive"
                aria-expanded={false}
                disabled={projects.pending}
                title={row.path}
                onClick={() => projects.activate(row.key)}
              >
                <Icon name="right" size={13} />
                <Icon name="folder" size={16} />
                <span>{workspaceInfo(row.path).name}</span>
                {row.busy && (
                  <span
                    className="thread-status"
                    data-state="running"
                    aria-label={t("working")}
                  />
                )}
              </Button>
              {row.key !== "main" && (
                <Button
                  type="button"
                  className="icon-button project-gear"
                  disabled={projects.pending || row.busy || row.dirty}
                  aria-label={`${t("closeProject")}: ${row.path}`}
                  title={t(
                    row.busy || row.dirty ? "projectInUse" : "closeProject",
                  )}
                  onClick={() => void projects.close(row.key)}
                >
                  <Icon name="close" size={14} />
                </Button>
              )}
            </div>
          ))}
        {workspace && (
          <div className="project-group">
            <div className="project-heading">
              <Button
                className="project-row"
                aria-current="true"
                type="button"
                title={workspace.path}
                aria-expanded={expanded || !!query}
                disabled={!!query}
                onClick={() => setExpanded(!expanded)}
              >
                <Icon
                  name={expanded || query ? "chevron" : "right"}
                  size={13}
                />
                <Icon name="folder" size={16} />
                <span>{workspace.name}</span>
              </Button>
              {projects && projects.active !== "main" && (
                <Button
                  type="button"
                  className="icon-button project-gear"
                  disabled={
                    projects.pending ||
                    busy ||
                    projects.rows.some(
                      (row) => row.key === projects.active && row.dirty,
                    )
                  }
                  title={t(
                    busy ||
                      projects.rows.some(
                        (row) => row.key === projects.active && row.dirty,
                      )
                      ? "projectInUse"
                      : "closeProject",
                  )}
                  aria-label={t("closeProject")}
                  onClick={() => void projects.close(projects.active)}
                >
                  <Icon name="close" size={14} />
                </Button>
              )}
              <Button
                className="icon-button project-gear"
                type="button"
                onClick={onProjectSettings}
                aria-label={t("projectSettings")}
                title={t("projectSettings")}
              >
                <Icon name="settings" size={15} />
              </Button>
            </div>
            {query && onSearchMessages && (
              <MessageLookup
                t={t}
                lookup={lookup}
                selected={conversation.sessionId}
                disabled={busy}
                onBack={() => {
                  lookup.clear();
                  search.current?.focus();
                }}
                onChoose={(id, thread) => {
                  clearFilter();
                  setExpanded(true);
                  onSelectSession(id, thread);
                }}
              />
            )}
            {showList && visibleRows.map(renderThread)}
            {showList && (hasOverflow || sessionPage?.more) && (
              <div className="history-pagination">
                {(!moreOpen || sessionPage?.more) && (
                  <Button
                    type="button"
                    disabled={busy || sessionPage?.busy}
                    aria-expanded={moreOpen}
                    aria-describedby={
                      hiddenCurrent ? "earlier-current-thread" : undefined
                    }
                    onClick={(event) => {
                      remember(event.currentTarget);
                      setMoreOpen(true);
                      if (
                        sessionPage?.more &&
                        (moreOpen || !hasOverflow || sessionPage.firstPageOnly)
                      )
                        void onMoreSessions?.();
                    }}
                  >
                    {t(
                      sessionPage?.busy
                        ? "loadingSessions"
                        : "showMoreSessions",
                    )}
                  </Button>
                )}
                {hiddenActivity > 0 && (
                  <small role="status">
                    {t("deskHiddenActivity").replace(
                      "{count}",
                      String(hiddenActivity),
                    )}
                  </small>
                )}
                {hiddenCurrent && (
                  <small id="earlier-current-thread" role="status">
                    {t("deskHiddenCurrent")}
                  </small>
                )}
                {moreOpen && (
                  <Button
                    type="button"
                    disabled={sessionPage?.busy}
                    onClick={(event) => {
                      remember(event.currentTarget);
                      setMoreOpen(false);
                    }}
                  >
                    {t("collapseSessions")}
                  </Button>
                )}
                {sessionPage?.failed && (
                  <p role="alert">{t("loadSessionsFailed")}</p>
                )}
              </div>
            )}
            {!searching && query && !rows.length && (
              <p className="sidebar-empty-history" role="status">
                {t(
                  sessionPage?.more ? "noLoadedMatches" : "noMatchingSessions",
                )}
              </p>
            )}
          </div>
        )}
      </div>
      <div className="sidebar-bottom">
        <Button
          className="sidebar-settings-button icon-button"
          type="button"
          onClick={onSettings}
          aria-label={t("settings")}
          title={t("settings")}
        >
          <Icon name="settings" size={17} />
        </Button>
        <span
          className={`device-row is-${connection.tone}`}
          title={t(connection.detail)}
        >
          <Icon name="computer" size={15} />
          <span>{t("thisDevice")}</span>
          <span>
            {t(connection.tone === "ready" ? "online" : connection.label)}
          </span>
        </span>
      </div>
      {!compact && (
        <PaneDivider side="left" t={t} width={width} setWidth={setWidth} />
      )}
    </nav>
  );
}
