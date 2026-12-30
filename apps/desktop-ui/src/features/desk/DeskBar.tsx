import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { Popover } from "@base-ui/react/popover";
import { FloatingPanel } from "../../components/ui/FloatingPanel.js";
import { Button } from "@base-ui/react/button";
import { useLayoutEffect, useRef, useState } from "react";
import type { Localized, WorkPanel } from "../../app/workbench.js";
import { Icon } from "../../components/Icon.js";
import { composingKey } from "../preferences/keyboard.js";
import { panels, resourceTitle, surface } from "./resources.js";
import { useDesk, type Desk } from "./use-desk.js";
import "./desk.css";

function Tabs({ desk, t }: Localized & { desk: Desk }) {
  const { state, current } = desk;
  const list = useRef<HTMLDivElement>(null);
  const keyboard = useRef(false);
  useLayoutEffect(() => {
    const active = list.current?.querySelector<HTMLElement>(
      "[aria-selected=true]",
    );
    const reveal = () =>
      active?.parentElement?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
      });
    reveal();
    if (keyboard.current) active?.focus({ preventScroll: true });
    keyboard.current = false;
    const observer = new ResizeObserver(reveal);
    if (list.current) observer.observe(list.current);
    return () => observer.disconnect();
  }, [current?.id, state.tabs.length]);
  return (
    <BaseTabs.Root
      style={{ display: "contents" }}
      value={current?.id ?? null}
      onValueChange={(id) => {
        const next = state.tabs.find((item) => item.id === id);
        if (next) desk.navigate(next.resource);
      }}
    >
      <BaseTabs.List
        activateOnFocus
        className="desk-tabs"
        ref={list}
        aria-label={t("deskTabs")}
      >
        {state.tabs.map(({ resource, id }) => {
          const active = current?.id === id;
          const label = resourceTitle(resource, t);
          return (
            <div
              key={id}
              role="presentation"
              className={`desk-tab ${active ? "is-current" : ""}`}
            >
              <BaseTabs.Tab
                value={id}
                title={`${label} · ${t("deskTabHint")}`}
                aria-controls={active ? "desk-content" : undefined}
                onKeyDown={(e) => {
                  if (
                    composingKey(e.nativeEvent) ||
                    e.ctrlKey ||
                    e.altKey ||
                    e.metaKey
                  )
                    return;
                  if (e.key === "Delete") {
                    e.preventDefault();
                    keyboard.current = true;
                    desk.close(id);
                  }
                }}
              >
                <Icon name={panels[surface(resource)][0]} size={14} />
                <span>{label}</span>
              </BaseTabs.Tab>
              <Button
                type="button"
                className="icon-button"
                tabIndex={active ? 0 : -1}
                aria-label={`${t("deskClose")} · ${label}`}
                title={t("deskClose")}
                onClick={() => {
                  keyboard.current = true;
                  desk.close(id);
                }}
              >
                <Icon name="close" size={13} />
              </Button>
            </div>
          );
        })}
      </BaseTabs.List>
    </BaseTabs.Root>
  );
}
function TabMenu({ desk, t }: Localized & { desk: Desk }) {
  const [open, toggle] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const last = desk.state.recent.at(-1);
  function dismiss() {
    toggle(false);
  }
  return (
    <div className="desk-menu" ref={container}>
      <Popover.Root open={open} onOpenChange={(next) => toggle(next)}>
        <Popover.Trigger
          type="button"
          className="icon-button"
          title={t("deskMore")}
          aria-label={t("deskMore")}
        >
          <Icon name="more" />
        </Popover.Trigger>
        <FloatingPanel
          container={container}
          className="desk-actions"
          label={t("deskMore")}
        >
          <Button
            type="button"
            disabled={!last}
            onClick={() => {
              dismiss();
              if (last) desk.navigate(last.resource);
            }}
          >
            {t("deskReopen")}
          </Button>
          <Button
            type="button"
            onClick={() => {
              dismiss();
              desk.close();
            }}
          >
            {t("deskCloseAll")}
          </Button>
        </FloatingPanel>
      </Popover.Root>
    </div>
  );
}
export function DeskBar({
  t,
  panel,
  setPanel,
}: Localized & { panel: WorkPanel; setPanel: (v?: WorkPanel) => void }) {
  const desk = useDesk();
  const wide = desk?.state.wide;
  const zoom = t(wide ? "deskRestore" : "deskMax");
  return (
    <>
      <div className="activity-drawer-heading" data-tauri-drag-region="">
        {desk && (
          <Button
            type="button"
            className="icon-button"
            title={t("deskBack")}
            aria-label={t("deskBack")}
            disabled={!desk.canBack}
            onClick={() => desk.back()}
          >
            <Icon name="back" size={16} />
          </Button>
        )}
        <strong data-tauri-drag-region="">{t("deskTitle")}</strong>
        {desk && (
          <>
            <TabMenu desk={desk} t={t} />
            <Button
              type="button"
              className="icon-button"
              onClick={desk.maximize}
              title={zoom}
              aria-label={zoom}
              aria-pressed={wide}
            >
              <Icon name={wide ? "shrink" : "expand"} size={16} />
            </Button>
          </>
        )}
        <Button
          type="button"
          className="activity-drawer-close icon-button"
          data-testid="activity-drawer-close"
          onClick={() => setPanel()}
          aria-label={t("close")}
          title={t("close")}
        >
          <Icon name="close" />
        </Button>
      </div>
      <div className="surface-options" role="group" aria-label={t("deskViews")}>
        {(Object.keys(panels) as WorkPanel[]).map((id) => {
          const [icon, key, short] = panels[id];
          return (
            <Button
              key={id}
              data-panel={id}
              type="button"
              aria-pressed={panel === id}
              title={t(key)}
              aria-label={t(key)}
              onClick={() => setPanel(id)}
            >
              <Icon name={icon} size={16} />
              <span className="surface-label">{t(short)}</span>
            </Button>
          );
        })}
      </div>
      {desk && <Tabs desk={desk} t={t} />}
    </>
  );
}
