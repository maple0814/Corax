import type { ReactElement } from "react";
import type { ConversationUiState } from "../app/conversation-state.js";
import type { Connection, Preferences, Workspace } from "../app/workbench.js";
import { Icon } from "./Icon.js";

type Props = Preferences & {
  workspace?: Workspace;
  connection: Connection;
  conversation: ConversationUiState;
  sidebarOpen: boolean;
  onReconnect: () => void;
  onMobileMenu: () => void;
  onSearch: () => void;
};
export function WorkspaceHeader({
  t,
  language,
  toggleLanguage,
  workspace,
  connection,
  sidebarOpen,
  onReconnect,
  onMobileMenu,
  onSearch,
}: Props): ReactElement {
  return (
    <header className="workspace-header">
      <div className="workspace-titlebar">
        <button
          className="mobile-nav-button"
          type="button"
          onClick={onMobileMenu}
          aria-label={t(sidebarOpen ? "closeNavigation" : "openNavigation")}
          aria-controls="thread-navigation"
          aria-expanded={sidebarOpen}
        >
          <Icon name="panel" size={17} />
        </button>
        <div className="workspace-breadcrumb">
          <span>{t("conversation")}</span>
          <Icon name="right" size={13} />
          <strong>{workspace?.name ?? t("chooseWorkspace")}</strong>
          <span className="breadcrumb-dot" aria-hidden="true" />
          <span className="breadcrumb-status">Codex</span>
        </div>
        <div className="workspace-header-actions">
          <div
            className={`connection-indicator connection-state is-${connection.tone}`}
            role="status"
            title={t(connection.detail)}
          >
            <span />
            <span>{t(connection.label)}</span>
          </div>
          <button
            className="header-icon-button"
            type="button"
            onClick={onSearch}
            aria-label={t("search")}
            title={t("search")}
          >
            <Icon name="search" size={16} />
          </button>
          <button
            className="language-button"
            type="button"
            onClick={toggleLanguage}
            aria-label={t("switchLanguage")}
            title={t("switchLanguage")}
          >
            {languageLabel(language)}
          </button>
          <button
            className="header-reconnect"
            type="button"
            onClick={onReconnect}
          >
            <Icon name="reconnect" size={14} />
            <span>{t("reconnect")}</span>
          </button>
        </div>
      </div>
      <div className="workspace-subbar">
        {workspace ? (
          <span className="workspace-path">
            <Icon name="folder" size={14} /> <code>{workspace.path}</code>
          </span>
        ) : (
          <span className="workspace-path">{t("chooseWorkspace")}</span>
        )}
        <span className="subbar-separator" aria-hidden="true">
          ·
        </span>
        <span>{t("codexReadOnly")}</span>
        {workspace?.version && (
          <>
            <span className="subbar-separator" aria-hidden="true">
              ·
            </span>
            <span>{workspace.version}</span>
          </>
        )}
      </div>
    </header>
  );
}
function languageLabel(language: "zh-CN" | "en-US"): string {
  return language === "zh-CN" ? "中文" : "EN";
}
