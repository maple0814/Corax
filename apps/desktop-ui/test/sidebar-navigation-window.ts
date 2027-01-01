import { createElement as h, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { ConversationUiState } from "../src/app/conversation-state.js";
import {
  ActivityDrawer,
  type MonitorHandle,
} from "../src/components/ActivityDrawer.js";
import { TaskStrip } from "../src/components/TaskStrip.js";
import { Sidebar } from "../src/components/Sidebar.js";
import { DeskContext, useSessionDesk } from "../src/features/desk/use-desk.js";
import { panels } from "../src/features/desk/resources.js";
import { PreferencesContext } from "../src/features/preferences/runtime.js";
import { defaultPreferences } from "../src/features/preferences/model.js";
import {
  translate,
  type Language,
  type TranslationKey,
} from "../src/i18n/index.js";

function unexpected(): never {
  throw Error("sidebar_unexpected_command");
}

type Props = {
  language: Language;
  conversation: ConversationUiState;
  show: boolean;
  replaying: boolean;
};
function Probe({ language, conversation, show, replaying }: Props) {
  const monitor = useRef<MonitorHandle>(null);
  const [open, toggle] = useState(true);
  const workspace = "/a/project";
  const desk = useSessionDesk(workspace, conversation);
  const t = (key: TranslationKey) => translate(language, key);
  const general = { ...defaultPreferences.general, showNativeChildren: show };
  return h(
    PreferencesContext.Provider,
    { value: { ...defaultPreferences, general } },
    h(
      DeskContext.Provider,
      { value: desk },
      h(Sidebar, {
        language,
        t,
        workspace: { path: workspace, name: "project" },
        conversation,
        sessions: [],
        connection: {
          tone: "working",
          label: "working",
          detail: "localBridgeConnected",
        },
        compact: true,
        open,
        busy: true,
        width: 244,
        setWidth: unexpected,

        onToggle: () => toggle((current) => !current),
        onNew: unexpected,
        onSettings: unexpected,
        onProjectSettings: unexpected,
        onSelectSession: unexpected,
        onSelectWorkspace: unexpected,
      }),
      h(TaskStrip, {
        t,
        instances: conversation.instances,
        connected: !replaying,
        onOpen: (item) => {
          toggle(false);
          monitor.current?.open(item);
        },
      }),
      h(ActivityDrawer, {
        monitorRef: monitor,
        workspace,
        conversation,
        language,
        t,
        active: true,
        panel: desk.panel,
        setPanel: desk.setPanel,
        api: {
          connected: true,
          replaying,
          threshold: 80,
          intervene: unexpected,
        },
      }),
    ),
  );
}

export function verifySidebarNavigation(conversation: ConversationUiState) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("fixture_scope");
  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;inset:0;width:244px;height:600px;z-index:10000";
  document.body.append(host);
  const root = createRoot(host);
  const rows = () => [
    ...host.querySelectorAll<HTMLButtonElement>(".task-chip"),
  ];
  try {
    for (const language of ["zh-CN", "en-US"] as const) {
      const render = (
        show: boolean,
        replaying: boolean,
        state = conversation,
      ) =>
        flushSync(() =>
          root.render(
            h(Probe, { language, conversation: state, show, replaying }),
          ),
        );
      render(false, false);
      if (rows().length !== 0) throw Error("sidebar_native_filter");
      render(true, true);
      if (
        rows().length !== 1 ||
        rows().some(
          (row) =>
            !row
              .getAttribute("aria-label")
              ?.includes(translate(language, "instance_unknown")) ||
            !row.querySelector('[data-state="unknown"]'),
        )
      )
        throw Error("sidebar_sync_state");
      render(true, false);
      const child = rows().find((row) =>
        row.textContent?.includes(translate(language, "instance_child")),
      );
      if (!child || child.disabled || child.scrollWidth > child.clientWidth + 1)
        throw Error("sidebar_child_row");
      flushSync(() => child.click());
      const detail = () => host.querySelector(".instance-detail");
      if (
        !host.querySelector('nav.app-sidebar[aria-hidden="true"]') ||
        !detail() ||
        document.activeElement !== detail() ||
        detail()?.querySelector(".instance-identity")?.textContent !==
          "child c2"
      )
        throw Error("sidebar_child_focus");
      const panelIds = (Object.keys(panels) as (keyof typeof panels)[]).filter(
        (id) => id !== "overview" && id !== "diff",
      );
      const panelButtons = () =>
        host.querySelectorAll<HTMLButtonElement>(
          ".surface-options [data-panel]",
        );
      if (panelButtons().length !== panelIds.length)
        throw Error("workbench_panel_count");
      const picker = () =>
        host.querySelector<HTMLButtonElement>(".desk-picker")!;
      for (const id of panelIds) {
        if (picker().getAttribute("aria-expanded") !== "false")
          throw Error("picker_not_closed");
        flushSync(() => picker().click());
        const button = host.querySelector<HTMLButtonElement>(
          `.surface-options [data-panel="${id}"]`,
        );
        const [, , label, description] = panels[id];
        if (
          !button ||
          button.querySelector(".surface-label")?.textContent !==
            translate(language, label) ||
          getComputedStyle(button.querySelector(".surface-label")!).display ===
            "none"
        )
          throw Error(`workbench_panel_label_${id}`);
        flushSync(() => button.click());
        if (picker().getAttribute("aria-expanded") !== "false")
          throw Error("picker_still_open");
        const intro = host.querySelector<HTMLElement>(".desk-panel-intro");
        if (
          button.getAttribute("aria-pressed") !== "true" ||
          intro?.querySelector("h2")?.textContent !==
            translate(language, label) ||
          intro.querySelector("p")?.textContent !==
            translate(language, description)
        )
          throw Error(`workbench_panel_intro_${id}`);
        if (
          ["plans", "implementation", "evidence", "activity"].includes(id) &&
          !host.querySelector(".work-panel-empty")
        )
          throw Error(`workbench_panel_empty_${id}`);
      }
      flushSync(() =>
        host
          .querySelector<HTMLButtonElement>(
            '.surface-options [data-panel="agents"]',
          )
          ?.click(),
      );
      render(true, false, {
        ...conversation,
        instances: conversation.instances?.map((x) =>
          x.key === "second" ? { ...x, firstSeq: 99 } : x,
        ),
      });
      if (
        detail() ||
        !host
          .querySelector(".agent-monitor")
          ?.textContent?.includes(translate(language, "instanceMissing"))
      )
        throw Error("sidebar_stale_target");
      flushSync(() => root.render(null));
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
