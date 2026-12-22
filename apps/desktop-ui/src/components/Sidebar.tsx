import { useState, type ReactElement } from "react";
import type { SessionSummary } from "@corax/protocol";
import type { ConversationUiState } from "../app/conversation-state.js";
import type { LocalizedView, Workspace } from "../app/workbench.js";
import { Icon, BrandMark } from "./Icon.js";

type SidebarProps = LocalizedView & {
  workspace?: Workspace;
  conversation: ConversationUiState;
  sessions: SessionSummary[];
  open: boolean;
  compact: boolean;
  onToggle: () => void;
  onNew: () => void;
  onSelectSession: (sessionId: string) => void;
  onSearch: () => void;
  onSettings: () => void;
  onSelectWorkspace: () => void;
  workspaceSelecting: boolean;
  busy: boolean;
};

export function Sidebar({
  workspace,
  conversation,
  sessions,
  open,
  compact,
  onToggle,
  onNew,
  onSelectSession,
  onSearch,
  onSettings,
  onSelectWorkspace,
  workspaceSelecting,
  busy,
  t,
  language,
}: SidebarProps): ReactElement {
  const [filter, setFilter] = useState("");
  const shortcutModifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl";
  const sessionStatusLabel = (status: SessionSummary["status"]): string => {
    if (status === "running" || status === "starting")
      return t("sessionRunning");
    if (status === "interrupted") return t("sessionInterrupted");
    if (status === "failed" || status === "start_unknown")
      return t("sessionFailed");
    if (status === "closed") return t("sessionClosed");
    return t("sessionIdle");
  };
  const filtered = sessions
    .map((session, index) => ({
      session,
      index,
      date: new Date(session.updatedAt).toLocaleDateString(language),
    }))
    .filter(({ session, index, date }) =>
      `${t("conversation")} ${index + 1} ${sessionStatusLabel(session.status)} ${date}`
        .toLocaleLowerCase()
        .includes(filter.trim().toLocaleLowerCase()),
    );
  return (
    <nav
      className={`app-sidebar ${open ? "is-open" : "is-closed"}`}
      id="thread-navigation"
      aria-label={t("navigation")}
      aria-hidden={compact && !open}
      inert={compact && !open}
    >
      <div className="sidebar-topbar">
        <button
          className="sidebar-brand"
          type="button"
          onClick={onToggle}
          aria-label={open ? t("collapseSidebar") : t("expandSidebar")}
          title={open ? t("collapseSidebar") : t("expandSidebar")}
        >
          <BrandMark />
          {open && (
            <span>
              <strong>Corax</strong>
              <small>{t("localVersion")}</small>
            </span>
          )}
        </button>
        <button
          className="sidebar-icon-button"
          type="button"
          onClick={onToggle}
          aria-label={open ? t("collapseSidebar") : t("expandSidebar")}
        >
          <Icon name="panel" size={16} />
        </button>
      </div>
      {open && (
        <>
          <div className="sidebar-actions">
            <button
              className="sidebar-new-thread"
              type="button"
              onClick={onNew}
              disabled={busy}
            >
              <Icon name="compose" size={15} />
              <span>{t("newConversation")}</span>
              <kbd>{shortcutModifier} K</kbd>
            </button>
            <button className="sidebar-action" type="button" onClick={onSearch}>
              <Icon name="search" size={15} />
              <span>{t("search")}</span>
              <kbd>{shortcutModifier} F</kbd>
            </button>
          </div>
          <div className="sidebar-section">
            <div className="sidebar-section-heading">
              <span>{t("projects")}</span>
            </div>
            {workspace ? (
              <button
                className="project-row is-active"
                type="button"
                onClick={onSelectWorkspace}
                disabled={workspaceSelecting || busy}
                title={workspace.path}
              >
                <Icon name="folder" size={15} />
                <span>{workspace.name}</span>
                <i aria-hidden="true" />
              </button>
            ) : (
              <button
                className="workspace-picker-button"
                type="button"
                onClick={onSelectWorkspace}
                disabled={workspaceSelecting}
              >
                <Icon name="folder" size={15} />
                <span>
                  {workspaceSelecting ? t("connecting") : t("chooseWorkspace")}
                </span>
                <Icon name="right" size={14} />
              </button>
            )}
          </div>
          <div className="sidebar-section sidebar-threads">
            <div className="sidebar-section-heading">
              <span>{t("conversation")}</span>
              <span className="sidebar-count">{sessions.length}</span>
            </div>
            {sessions.length > 0 && (
              <input
                type="search"
                className="history-filter"
                aria-label={t("filterHistory")}
                placeholder={t("filterHistory")}
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
            )}
            {filtered.length === 0 ? (
              <div className="sidebar-empty-history">
                {t(
                  sessions.length
                    ? "noMatchingSessions"
                    : "noSavedConversations",
                )}
              </div>
            ) : (
              filtered.map(({ session, index, date }) => {
                const selected = conversation.sessionId === session.id;
                return (
                  <button
                    className={`thread-item ${selected ? "has-messages" : ""}`}
                    type="button"
                    key={session.id}
                    onClick={() => onSelectSession(session.id)}
                    disabled={workspaceSelecting || busy || selected}
                    aria-current={selected ? "page" : undefined}
                    aria-label={`${t("conversation")} ${index + 1}, ${sessionStatusLabel(session.status)}`}
                  >
                    <span className="thread-live-dot" aria-hidden="true" />
                    <span className="thread-item-copy">
                      <strong>
                        {t("conversation")} {index + 1}
                      </strong>
                      <small>
                        {sessionStatusLabel(session.status)} · {date}
                      </small>
                    </span>
                    <Icon name="chat" size={14} />
                  </button>
                );
              })
            )}
          </div>
        </>
      )}
      <div className="sidebar-bottom">
        {open && (
          <button
            className="sidebar-settings-button"
            type="button"
            onClick={onSettings}
            aria-label={t("settings")}
            title={t("settings")}
          >
            <Icon name="settings" size={17} />
          </button>
        )}
      </div>
    </nav>
  );
}
