import { modelConnection, remoteAgent } from "@corax/protocol";
import { Button } from "@base-ui/react/button";
import { Input } from "@base-ui/react/input";
import { useContext, useState, type ReactElement } from "react";
import { attention, visibleSessions } from "../features/desk/attention.js";
import { sessionLabel, type SessionRow } from "../app/session-labels.js";
import { MessageLookup, useMessageLookup } from "./MessageLookup.js";
import type { SearchMessages } from "../app/message-search.js";
import { historyFilter } from "../app/history-filter.js";
import { useHistoryNavigation } from "./use-history-navigation.js";
import { sidebarSessions } from "../features/sessions/sidebar-sessions.js";
import { PreferencesContext } from "../features/preferences/runtime.js";
import type { ConversationUiState } from "../app/conversation-state.js";
import {
  type Connection,
  type LocalizedView,
  type Workspace,
  type Localized,
} from "../app/workbench.js";
import { PaneDivider, type PaneWidth } from "./PaneDivider.js";
import { composingKey } from "../features/preferences/keyboard.js";
import { Icon, BrandMark } from "./Icon.js";
import type { ProjectNavigation } from "../app/ProjectHost.js";
import { workspaceInfo } from "../app/workbench.js";
import { MessageShelf } from "../features/bookmarks/MessageShelf.js";
import type { Bookmarks } from "../features/bookmarks/use-bookmarks.js";
import { Inbox } from "../features/inbox/Inbox.js";
import { Collections } from "../features/sessions/Collections.js";
import { SessionActions } from "../features/sessions/SessionActions.js";
import { SessionPreviewTooltip } from "../features/sessions/SessionPreviewTooltip.js";
import { ThreadAge } from "../features/sessions/ThreadAge.js";
import type { ProviderSettings } from "@corax/protocol";

type SidebarProps = LocalizedView &
  PaneWidth & {
    workspace?: Workspace;
    conversation: ConversationUiState;
    providers?: ProviderSettings;
    nextTarget?: string;
    nativeReady?: boolean;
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
    onGlobalSearch?: () => void;
    bookmarks?: Bookmarks;
    onInbox?: () => void;
    dueTasks?: { count: number; open: () => void };
    onSelectSession: (sessionId: string, threadId?: string) => void;
    onPreviewSession?: (
      sessionId: string,
      threadId: string,
    ) => Promise<string | undefined>;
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
type SidebarProject = Omit<
  Pick<
    ProjectNavigation["rows"][number],
    | "key"
    | "path"
    | "busy"
    | "dirty"
    | "ready"
    | "sessions"
    | "sessionPage"
    | "library"
    | "selectedId"
    | "sessionTitlesSupported"
    | "previewSession"
    | "unassociated"
  >,
  "previewSession"
> & { previewSession?: ProjectNavigation["rows"][number]["previewSession"] };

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

export function Sidebar({
  workspace,
  conversation,
  providers,
  nextTarget,
  nativeReady,
  sessions,
  sessionPage,
  onMoreSessions,
  onSearchMessages,
  connection,
  open,
  compact,
  onToggle,
  onNew,
  onGlobalSearch,
  onInbox,
  dueTasks,
  bookmarks,
  onSelectSession,
  onPreviewSession,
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
  const { general } = useContext(PreferencesContext);
  const actual =
    conversation.turnStatus === "running"
      ? conversation.main
      : (nextTarget ?? conversation.main ?? providers?.main);
  const runtime = remoteAgent(actual);
  const agentName =
    runtime === "claude-code"
      ? t("providerClaude")
      : runtime === "antigravity"
        ? t("providerAntigravity")
        : runtime === "grok-build"
          ? t("providerGrokBuild")
          : runtime === "gemini"
            ? t("providerGemini")
            : t("codex");
  const selected =
    actual === "codex" ? nativeReady : !!modelConnection(providers, actual);
  const [filter, setFilter] = useState("");
  const { query, matches } = historyFilter(filter, language);
  const activeRow = projects?.rows.find((row) => row.key === projects.active);
  const lookup = useMessageLookup(
    filter,
    open ? (activeRow?.path ?? workspace?.path) : undefined,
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
  const [moreOpenByProject, setMoreOpenByProject] = useState<
    Record<string, boolean>
  >({});
  const fallbackProject: SidebarProject | undefined = workspace
    ? {
        key: "main",
        path: workspace.path,
        unassociated: false,
        busy,
        dirty: false,
        ready: connection.tone === "ready",
        sessions,
        sessionPage: sessionPage ?? {
          more: false,
          busy: false,
          failed: false,
          firstPageOnly: true,
        },
        sessionTitlesSupported,
        previewSession: onPreviewSession,
      }
    : undefined;
  const projectRows: SidebarProject[] = projects?.rows.length
    ? projects.rows
    : fallbackProject
      ? [fallbackProject]
      : [];
  const renderProjectGroup = (row: SidebarProject) => {
    const key = row.key;
    const active =
      key === (projects?.active ?? "main") &&
      (!!workspace || !!row.unassociated);
    const projectName = row.unassociated
      ? t("unassociatedConversation")
      : active
        ? (workspace?.name ?? workspaceInfo(row.path).name)
        : workspaceInfo(row.path).name;
    const projectBusy = active ? busy : row.busy;
    const page = row.sessionPage;
    const moreOpen = moreOpenByProject[key] ?? false;
    const selectedSession = active ? conversation.sessionId : undefined;
    const projectRows = sidebarSessions(
      row.sessions,
      general,
      selectedSession ?? row.selectedId,
      !!query,
    )
      .map((session) => ({
        session,
        title: sessionLabel(session, t),
        attention: attention(session, conversation),
      }))
      .filter(({ title, session, attention: notice }) =>
        matches(session.number, () =>
          [
            projectName,
            title,
            t(statusKeys[session.status]),
            session.status === "closed" ? t("doneThreads") : "",
            new Date(session.updatedAt).toLocaleDateString(language),
            notice && t(notice),
          ].join(" "),
        ),
      );
    const pins = projectRows.filter((r) => r.session.marks?.pinned);
    const { visibleRows, hiddenActivity, hiddenCurrent, hasOverflow } =
      visibleSessions(
        projectRows.filter((r) => !r.session.marks?.pinned),
        selectedSession,
        moreOpen,
      );
    const showProjectSessions = !searching && (!active || expanded || !!query);
    const renameSession = active
      ? onRenameSession
      : projects
        ? (sessionId: string, title: string) =>
            projects.renameSession(key, sessionId, title)
        : undefined;
    const renderThread = ({
      session,
      title,
      attention: notice,
    }: (typeof projectRows)[number]) => {
      const selected = active && conversation.sessionId === session.id;
      return (
        <SessionActions
          key={session.id}
          enabled={
            !!renameSession && row.sessionTitlesSupported === true && row.ready
          }
          library={row.library}
          managing={page.busy}
          session={session}
          archiveBlocked={
            projectBusy ||
            (row.dirty &&
              session.id === (active ? selectedSession : row.selectedId)) ||
            page.busy ||
            !!notice ||
            !!projects?.pending
          }
          title={session.title ?? title}
          onRename={(nextTitle) =>
            renameSession?.(session.id, nextTitle) ?? Promise.resolve(false)
          }
          t={t}
        >
          <SessionPreviewTooltip
            sessionId={session.id}
            threadId={session.threadId}
            title={title}
            updatedAt={session.updatedAt}
            loadPreview={row.previewSession}
            t={t}
            language={language}
          >
            <Button
              className="thread-item"
              type="button"
              disabled={
                projects?.pending ||
                page.busy ||
                projectBusy ||
                (!active && !row.ready) ||
                selected
              }
              aria-current={selected ? "page" : undefined}
              onClick={() =>
                active
                  ? onSelectSession(session.id, session.threadId)
                  : projects?.selectSession(key, session.id, session.threadId)
              }
            >
              {session.marks?.pinned && (
                <span className="library-pin" title={t("sessionPinned")}>
                  <Icon name="pin" size={14} />
                </span>
              )}
              {session.unreadSeq && (
                <span
                  className="session-unread"
                  role="img"
                  aria-label={t("sessionUnread")}
                  title={t("sessionUnread")}
                />
              )}
              {session.hasDraft && (
                <span className="session-draft">{t("sessionDraft")}</span>
              )}
              <strong>{title}</strong>
              {session.marks?.favorite && (
                <span className="library-star" title={t("sessionFavorite")}>
                  <Icon name="star" size={13} />
                </span>
              )}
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
              <span
                className="thread-status"
                data-state={session.status}
                title={t(statusKeys[session.status])}
              >
                <span className="sr-only">{t(statusKeys[session.status])}</span>
              </span>
            </Button>
          </SessionPreviewTooltip>
        </SessionActions>
      );
    };
    return (
      <div
        className="project-group"
        data-project-key={key}
        data-active={active ? "true" : "false"}
        key={key}
      >
        <div className="project-heading">
          <Button
            className={`project-row${active ? "" : " project-inactive"}`}
            aria-current={active ? "true" : undefined}
            type="button"
            title={row.unassociated ? t("unassociatedConversation") : row.path}
            aria-expanded={active ? expanded || !!query : undefined}
            disabled={active ? !!query : projects?.pending}
            onClick={() =>
              active ? setExpanded(!expanded) : projects?.activate(key)
            }
          >
            <Icon name={row.unassociated ? "chat" : "folder"} size={16} />
            <span>{projectName}</span>
            {row.busy && (
              <span
                className="thread-status"
                data-state="running"
                aria-label={t("working")}
              />
            )}
          </Button>
          {projects && active && key !== "main" && (
            <Button
              type="button"
              className="icon-button project-gear"
              disabled={projects.pending || row.busy || row.dirty}
              title={t(row.busy || row.dirty ? "projectInUse" : "closeProject")}
              aria-label={`${t("closeProject")}: ${projectName}`}
              onClick={() => void projects.close(key)}
            >
              <Icon name="close" size={14} />
            </Button>
          )}
          {projects && !active && key !== "main" && (
            <Button
              type="button"
              className="icon-button project-gear"
              disabled={projects.pending || row.busy || row.dirty}
              aria-label={`${t("closeProject")}: ${row.path}`}
              title={t(row.busy || row.dirty ? "projectInUse" : "closeProject")}
              onClick={() => void projects.close(key)}
            >
              <Icon name="close" size={14} />
            </Button>
          )}
          {active && !row.unassociated && (
            <Button
              className="icon-button project-gear"
              type="button"
              onClick={onProjectSettings}
              aria-label={t("projectSettings")}
              title={t("projectSettings")}
            >
              <Icon name="settings" size={15} />
            </Button>
          )}
        </div>
        {active && query && onSearchMessages && (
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
        {showProjectSessions && pins.map(renderThread)}
        {showProjectSessions && !!pins.length && !!visibleRows.length && (
          <div className="pin-divider" />
        )}
        {showProjectSessions && visibleRows.map(renderThread)}
        {showProjectSessions && (hasOverflow || page.more) && (
          <div className="history-pagination" data-project-key={key}>
            {(!moreOpen || page.more) && (
              <Button
                type="button"
                disabled={projects?.pending || projectBusy || page.busy}
                aria-expanded={moreOpen}
                aria-describedby={
                  hiddenCurrent
                    ? active
                      ? "earlier-current-thread"
                      : `earlier-current-thread-${key}`
                    : undefined
                }
                onClick={(event) => {
                  remember(event.currentTarget);
                  setMoreOpenByProject((previous) => ({
                    ...previous,
                    [key]: true,
                  }));
                  if (
                    page.more &&
                    (moreOpen || !hasOverflow || page.firstPageOnly)
                  ) {
                    if (active) void onMoreSessions?.();
                    else projects?.loadMoreSessions(key);
                  }
                }}
              >
                {t(page.busy ? "loadingSessions" : "showMoreSessions")}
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
              <small
                id={
                  active
                    ? "earlier-current-thread"
                    : `earlier-current-thread-${key}`
                }
                role="status"
              >
                {t("deskHiddenCurrent")}
              </small>
            )}
            {moreOpen && (
              <Button
                type="button"
                disabled={page.busy}
                onClick={(event) => {
                  remember(event.currentTarget);
                  setMoreOpenByProject((previous) => ({
                    ...previous,
                    [key]: false,
                  }));
                }}
              >
                {t("collapseSessions")}
              </Button>
            )}
            {page.failed && <p role="alert">{t("loadSessionsFailed")}</p>}
          </div>
        )}
        {!searching && query && active && !projectRows.length && (
          <p className="sidebar-empty-history" role="status">
            {t(page.more ? "noLoadedMatches" : "noMatchingSessions")}
          </p>
        )}
      </div>
    );
  };
  const projectGroups = projectRows.map(renderProjectGroup);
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
          {!filter && onGlobalSearch && (
            <Button
              type="button"
              className="global-search-key"
              aria-label={t("globalSearch")}
              title={t("globalSearch")}
              onClick={onGlobalSearch}
            >
              <kbd>
                {navigator.platform.startsWith("Mac") ? "⌘K" : "Ctrl+K"}
              </kbd>
            </Button>
          )}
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
          disabled={busy || (!workspace && !activeRow?.unassociated)}
          aria-label={t("newConversation")}
          title={t("newConversation")}
        >
          <Icon name="compose" size={17} />
        </Button>
      </div>
      <div className="sidebar-threads">
        {!query && projects && (
          <Inbox
            dueTasks={dueTasks}
            t={t}
            projects={projects}
            onChoose={() => {
              setExpanded(true);
              onInbox?.();
            }}
          />
        )}
        {!query && activeRow && projects && bookmarks && (
          <MessageShelf
            key={activeRow.path}
            api={bookmarks}
            c={conversation}
            projects={projects}
            t={t}
            onChoose={onInbox}
          />
        )}
        {!query && (
          <Collections
            t={t}
            projects={projectRows}
            pending={!!projects?.pending}
            open={(key, id, thread) => {
              setExpanded(true);
              if (key === (projects?.active ?? "main")) {
                if (
                  id !== conversation.sessionId ||
                  thread !== conversation.threadId
                )
                  onSelectSession(id, thread);
              } else projects?.selectSession(key, id, thread);
            }}
          />
        )}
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
                  ? "icon-button project-add"
                  : "workspace-picker-button project-add"
              }
              type="button"
              disabled={workspace ? projects?.pending : busy}
              onClick={onAddProject ?? onSelectWorkspace}
              title={t("addProject")}
              aria-label={t("addProject")}
            >
              <Icon name="plus" size={15} />
              {!workspace && t("addProject")}
            </Button>
          </div>
        </div>
        {!query &&
          workspace &&
          projects?.withoutProject &&
          !projects.rows.some((r) => r.unassociated) && (
            <Button
              type="button"
              className="project-row project-inactive"
              disabled={
                projects.pending ||
                projects.rows.some(
                  (r) => r.key === "main" && (r.dirty || r.busy),
                )
              }
              onClick={() => void projects.withoutProject?.()}
            >
              <Icon name="chat" size={16} />
              <span>{t("unassociatedConversation")}</span>
            </Button>
          )}
        {projectGroups}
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
          <span>{actual ? agentName : t("chooseModel")}</span>
          <span>
            {t(
              connection.tone !== "ready"
                ? connection.label
                : conversation.turnStatus === "running"
                  ? "routeLive"
                  : selected
                    ? "routeReady"
                    : "routeUnavailable",
            )}
          </span>
        </span>
      </div>
      {!compact && (
        <PaneDivider side="left" t={t} width={width} setWidth={setWidth} />
      )}
    </nav>
  );
}
