import type { ReactElement } from "react";
import type { ConversationUiState } from "../app/conversation-state.js";
import type { Preferences, Workspace } from "../app/workbench.js";
import { Icon, BrandMark } from "./Icon.js";

type SidebarProps = Preferences & {
  workspace?: Workspace;
  conversation: ConversationUiState;
  open: boolean;
  compact: boolean;
  onToggle: () => void;
  onNew: () => void;
  onSearch: () => void;
  onSettings: () => void;
  onSelectWorkspace: () => void;
  workspaceSelecting: boolean;
  busy: boolean;
};

export function Sidebar({
  workspace,
  conversation,
  open,
  compact,
  onToggle,
  onNew,
  onSearch,
  onSettings,
  onSelectWorkspace,
  workspaceSelecting,
  busy,
  t,
  toggleLanguage,
}: SidebarProps): ReactElement {
  const hasMessages = conversation.messages.length > 0;
  const shortcutModifier = navigator.platform.startsWith("Mac") ? "⌘" : "Ctrl";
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
              <span className="sidebar-count">
                {conversation.messages.length ? "1" : "0"}
              </span>
            </div>
            <div
              className={`thread-item ${hasMessages ? "has-messages" : ""}`}
              aria-current="page"
            >
              <span className="thread-live-dot" aria-hidden="true" />
              <span className="thread-item-copy">
                <strong>
                  {hasMessages ? t("currentCodexThread") : t("newConversation")}
                </strong>
                <small>
                  {hasMessages ? t("workingInWorkspace") : t("readyToStart")}
                </small>
              </span>
              <Icon name="chat" size={14} />
            </div>
          </div>
        </>
      )}
      <div className="sidebar-bottom">
        {open && (
          <>
            <button
              className="sidebar-action"
              type="button"
              onClick={onSettings}
            >
              <Icon name="settings" size={15} />
              <span>{t("settings")}</span>
            </button>
            <button
              className="sidebar-action"
              type="button"
              onClick={toggleLanguage}
              aria-label={t("switchLanguage")}
            >
              <Icon name="language" size={15} />
              <span>{t("language")}</span>
            </button>
          </>
        )}
      </div>
    </nav>
  );
}
