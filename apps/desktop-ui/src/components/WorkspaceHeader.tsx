import { Popover } from "@base-ui/react/popover";
import { FloatingPanel } from "./ui/FloatingPanel.js";
import { Button } from "@base-ui/react/button";
import { useRef, useState, type ReactElement } from "react";
import {
  type Connection,
  type Localized,
  type Workspace,
} from "../app/workbench.js";
import { DetailDensity } from "../features/desk/DetailDensity.js";
import { Icon } from "./Icon.js";

type Props = Localized & {
  workspace?: Workspace;
  unassociated?: boolean;
  title: string;
  connection: Connection;
  sidebarOpen: boolean;
  busy: boolean;
  adding?: boolean;
  onReconnect: () => void;
  onMobileMenu: () => void;
  onSearch: () => void;
  onNew: () => void;
  onProject: () => void;
  onChoose: () => void;
  tools?: { active: boolean; due: boolean; open: () => void };
  onPanel: () => void;
  panelOpen: boolean;
  onPrompts: () => void;
  promptDisabled: boolean;
};
export function WorkspaceHeader({
  t,
  workspace,
  unassociated,
  title,
  connection,
  sidebarOpen,
  busy,
  adding,
  onReconnect,
  onMobileMenu,
  onSearch,
  onNew,
  onProject,
  onChoose,
  tools,
  onPanel,
  panelOpen,
  onPrompts,
  promptDisabled,
}: Props): ReactElement {
  const [menu, setMenu] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  return (
    <header className="workspace-header" data-tauri-drag-region="">
      <div className="workspace-titlebar" data-tauri-drag-region="">
        <Button
          className="mobile-nav-button icon-button"
          type="button"
          onClick={onMobileMenu}
          aria-label={t("openNavigation")}
          aria-expanded={sidebarOpen}
          aria-controls="thread-navigation"
        >
          <Icon name="panel" />
        </Button>
        <div className="workspace-breadcrumb" data-tauri-drag-region="">
          <Button
            className="workspace-project"
            type="button"
            onClick={onProject}
            title={workspace?.path ?? t("chooseWorkspace")}
          >
            <Icon name={unassociated ? "chat" : "folder"} size={15} />
            <span>
              {workspace?.name ??
                t(unassociated ? "unassociatedConversation" : "projects")}
            </span>
          </Button>
          <span className="divider">/</span>
          <strong title={title}>{title}</strong>
        </div>
        <span
          className={`connection-state is-${connection.tone}`}
          role="status"
          title={t(connection.detail)}
        >
          {(workspace || unassociated) && connection.tone !== "ready"
            ? t(connection.label)
            : null}
        </span>
        <div className="workspace-header-actions">
          {connection.tone === "error" && (workspace || unassociated) && (
            <Button
              type="button"
              className="header-reconnect icon-button"
              onClick={onReconnect}
              title={t("reconnect")}
              aria-label={t("reconnect")}
            >
              <Icon name="reconnect" />
            </Button>
          )}
          <Button
            type="button"
            className="icon-button toolbar-search"
            onClick={onSearch}
            aria-label={t("search")}
            title={t("search")}
          >
            <Icon name="search" />
          </Button>
          {tools && (
            <Button
              className={
                "icon-button studio-trigger" + (tools.due ? " has-due" : "")
              }
              aria-expanded={tools.active}
              title={t(tools.due ? "studioReady" : "studioTools")}
              aria-label={t("studioTools")}
              onClick={tools.open}
            >
              <Icon name="terminal" size={17} />
            </Button>
          )}
          <DetailDensity t={t} />
          <div className="toolbar-more" ref={container}>
            <Popover.Root open={menu} onOpenChange={(next) => setMenu(next)}>
              <Popover.Trigger
                type="button"
                className="icon-button"
                title={t("moreActions")}
                aria-label={t("moreActions")}
              >
                <Icon name="more" size={19} />
              </Popover.Trigger>
              <FloatingPanel
                container={container}
                className="toolbar-menu"
                label={t("moreActions")}
                onClick={() => setMenu(false)}
              >
                <Button
                  type="button"
                  className="menu-search"
                  onClick={onSearch}
                >
                  <Icon name="search" />
                  {t("search")}
                </Button>
                <Button
                  type="button"
                  disabled={busy || (!workspace && !unassociated)}
                  onClick={onNew}
                >
                  <Icon name="compose" />
                  {t("newConversation")}
                </Button>
                <Button
                  type="button"
                  disabled={promptDisabled}
                  onClick={onPrompts}
                >
                  <Icon name="spark" />
                  {t("prompts")}
                </Button>
                <Button
                  type="button"
                  disabled={adding ?? busy}
                  onClick={onChoose}
                >
                  <Icon name="folder" />
                  {t("addProject")}
                </Button>
                {workspace && (
                  <Button type="button" onClick={onProject}>
                    <Icon name="settings" />
                    {t("projectSettings")}
                  </Button>
                )}
                <Button
                  type="button"
                  disabled={(!workspace && !unassociated) || busy}
                  onClick={onReconnect}
                >
                  <Icon name="reconnect" />
                  {t("reconnect")}
                </Button>
              </FloatingPanel>
            </Popover.Root>
          </div>
          <Button
            type="button"
            className="icon-button panel-toggle"
            onClick={onPanel}
            aria-label={t("openPanel")}
            title={t("openPanel")}
            aria-expanded={panelOpen}
            aria-controls="codex-activity-drawer"
          >
            <Icon name="rightPanel" size={18} />
          </Button>
        </div>
      </div>
    </header>
  );
}
