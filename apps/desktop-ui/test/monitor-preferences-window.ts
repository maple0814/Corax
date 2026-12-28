import { dropdownOptions } from "./dropdown-window.js";
import { verifySidebarNavigation } from "./sidebar-navigation-window.js";
import { verifyMonitorReload } from "./monitor-reload-window.js";
// Isolated WebView only. Render the same drawer and automatic-open hook as the
// desktop, without attaching a Runner, provider or persistent preference store.
import { createElement as h, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-state.js";
import type { WorkPanel } from "../src/app/workbench.js";
import {
  ActivityDrawer,
  type MonitorHandle,
} from "../src/components/ActivityDrawer.js";
import { defaultPreferences } from "../src/features/preferences/model.js";
import { PreferencesContext } from "../src/features/preferences/runtime.js";
import { useMonitorNotice } from "../src/features/workbench/use-monitor-notice.js";
import { translate } from "../src/i18n/index.js";

type Signal = NonNullable<ConversationUiState["monitorNotice"]>;
type Props = {
  workspace: string;
  notice: Signal;
  available: boolean;
  show: boolean;
  enabled: boolean;
  conversation: ConversationUiState;
};

function Probe({
  workspace,
  notice,
  available,
  show,
  enabled,
  conversation,
}: Props) {
  const [panel, setPanel] = useState<WorkPanel>();
  const monitor = useRef<MonitorHandle>(null);
  const general = {
    ...defaultPreferences.general,
    autoOpenMonitor: enabled,
    showNativeChildren: show,
    showEndedAgents: false,
  };
  useMonitorNotice(
    notice,
    general,
    available && !panel,
    setPanel,
    (instanceKey) => monitor.current?.openByKey(instanceKey) ?? false,
  );
  return h(
    PreferencesContext.Provider,
    { value: { ...defaultPreferences, general } },
    h(ActivityDrawer, {
      monitorRef: monitor,
      workspace,
      t: (key) => translate("en-US", key),
      language: "en-US",
      conversation,
      active: false,
      panel,
      setPanel,
      api: {
        connected: true,
        threshold: 80,
        intervene: async () => {
          throw new Error("monitor_command");
        },
      },
    }),
  );
}

export async function verifyMonitorPreferences() {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("fixture_scope");
  verifyMonitorReload();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const now = new Date().toISOString();
  const common = {
    start: now,
    updated: now,
    model: "same",
    root: "main:t",
    state: "running",
  } as const;
  const conversation: ConversationUiState = {
    ...initialConversationState,
    sessionId: "s",
    threadId: "parent",
    instances: [
      {
        ...common,
        role: "main",
        key: "main:t",
        firstSeq: 1,
        thread: "parent",
        turn: "t",
        nativeReceipt: { start: 1 },
      },
      {
        ...common,
        role: "child",
        key: "first",
        firstSeq: 2,
        thread: "child",
        parent: "parent",
        parentKey: "main:t",
        parentFirstSeq: 1,
        turn: "c1",
        nativeReceipt: { start: 2, end: 3 },
        end: now,
        state: "completed",
      },
      {
        ...common,
        role: "child",
        key: "second",
        firstSeq: 4,
        thread: "child",
        parent: "parent",
        parentKey: "main:t",
        parentFirstSeq: 1,
        turn: "c2",
        nativeReceipt: { start: 4 },
      },
    ],
  };
  verifySidebarNavigation(conversation);
  const props: Props = {
    workspace: "/a/project",
    notice: { eventId: "old", kind: "run" },
    available: true,
    show: false,
    enabled: true,
    conversation,
  };
  const render = async (patch: Partial<Props> = {}) => {
    Object.assign(props, patch);
    flushSync(() => root.render(h(Probe, { ...props })));
  };
  const one = (s: string) => host.querySelector<HTMLElement>(s);
  const click = async (s: string) => {
    const el = one(s);
    if (!el) throw new Error("monitor_button");
    flushSync(() => el.click());
  };
  const closed = () => {
    if (one(".activity-drawer.is-open")) throw new Error("monitor_stole_panel");
  };
  const cards = () => host.querySelectorAll(".instance-entry").length;
  const detail = () => one(".instance-detail > small")?.textContent;
  try {
    await render();
    closed();
    await render({
      notice: { eventId: "hidden", kind: "child", instanceKey: "second" },
    });
    closed();
    await render({ show: true });
    closed();
    await render({ notice: { eventId: "off", kind: "run" }, enabled: false });
    closed();
    await render({ enabled: true });
    closed();
    await render({
      notice: { eventId: "busy", kind: "run" },
      available: false,
    });
    closed();
    await render({ available: true });
    closed();
    await render({
      notice: { eventId: "live", kind: "child", instanceKey: "second" },
    });
    if (cards() !== 2) throw new Error("monitor_live_child");
    if (detail() !== "child c2") throw new Error("monitor_auto_selected_child");
    await click(".instance-entry:nth-of-type(2)");
    if (detail() !== "child c2") throw new Error("monitor_wrong_turn");
    await render({ show: false });
    if (
      cards() !== 1 ||
      detail() ||
      !one('[role="status"]') ||
      one(".attempt-actions")
    )
      throw new Error("monitor_hidden_selection");
    await render({ show: true });
    if (detail() !== "child c2") throw new Error("monitor_lost_target");
    for (const patch of [
      { conversation: { ...conversation, sessionId: "another" } },
      { conversation: { ...conversation, threadId: "changed" } },
      { workspace: "/b/project" },
    ]) {
      await render(patch);
      if (detail() !== "parent t") throw new Error("monitor_foreign_choice");
      await click(".instance-entry:first-of-type");
      await render({ conversation, workspace: "/a/project" });
      if (detail() !== "child c2") throw new Error("monitor_return_choice");
    }
    await click(".activity-drawer-close");
    await render();
    closed();
    await click(".activity-drawer-toggle");
    await render({ notice: { eventId: "other", kind: "run" } });
    if (!one(".history-details")) throw new Error("monitor_replaced_panel");
    await click(".activity-drawer-close");
    closed();
    await render({ notice: { eventId: "start", kind: "run" }, show: false });
    if (cards() !== 1) throw new Error("monitor_live_run");
    await click('[data-panel="context"]');
    if (
      dropdownOptions(host.querySelector(".agent-monitor .ui-select"))
        .length !== 3 ||
      detail() !== "child c2"
    )
      throw new Error("monitor_filtered_context");
    await click('[data-panel="workflow"]');
    await click(".native-run li .native-instance");
    if (
      cards() !== 2 ||
      detail() !== "child c1" ||
      !one('[role="status"]')?.textContent?.includes("Temporarily")
    )
      throw new Error("monitor_hidden_target");
    await click('[data-panel="context"]');
    if (detail() !== "child c1" || one(".attempt-actions"))
      throw new Error("monitor_target_context");
    await click('[data-panel="agents"]');
    if (
      cards() !== 2 ||
      detail() !== "child c1" ||
      !one('[role="status"]')?.textContent?.includes("Temporarily")
    )
      throw new Error("monitor_return_reveal");
    await click(".activity-drawer-close");
    await click(".activity-drawer-toggle");
    await click('[data-panel="agents"]');
    if (
      detail() ||
      cards() !== 1 ||
      !one('[role="status"]')?.textContent?.includes("hidden")
    )
      throw new Error("monitor_reveal_retained");
    await render({
      conversation: {
        ...conversation,
        instances: conversation.instances?.filter((x) => x.key !== "first"),
      },
    });
    if (detail() || !one('[role="status"]')?.textContent?.includes("no longer"))
      throw new Error("monitor_evicted");
    const [main, first, second] = conversation.instances!;
    const branch = {
      ...second,
      key: "branch",
      firstSeq: 3,
      nativeReceipt: { start: 3 },
      thread: "nested",
      turn: "leaf",
      parent: "child",
      parentKey: first.key,
      parentFirstSeq: 2,
    };
    const earlier = { ...first, nativeReceipt: { start: 2, end: 4 } };
    const later = { ...second, firstSeq: 5, nativeReceipt: { start: 5 } };
    const nested = {
      ...conversation,
      instances: [main, branch, earlier, later],
    };
    await render({ conversation: nested, show: true });
    const chooseLeaf = async () => {
      await click('[data-panel="workflow"]');
      await click(".native-run li:nth-child(2) .native-instance");
      if (
        detail() !== "nested leaf" ||
        !one(".instance-parent")?.textContent?.includes("#2")
      )
        throw new Error("monitor_parent_identity");
    };
    await chooseLeaf();
    await click(".instance-parent");
    if (
      detail() !== "child c1" ||
      document.activeElement !== one(".instance-detail") ||
      !one('[role="status"]')?.textContent?.includes("Temporarily")
    )
      throw new Error("monitor_parent_filtered");
    await click('.instance-entry[aria-pressed="true"]');
    if (
      detail() !== "child c1" ||
      !one('.instance-entry[aria-pressed="true"]')?.textContent?.includes(
        "c1",
      ) ||
      !one('[role="status"]')?.textContent?.includes("Temporarily")
    )
      throw new Error("monitor_reselected_parent");
    await click(".instance-parent");
    if (
      detail() !== "parent t" ||
      cards() !== 3 ||
      one(".instance-parent") ||
      document.activeElement !== one(".instance-detail")
    )
      throw new Error("monitor_parent_root");
    await chooseLeaf();
    await click('[data-panel="context"]');
    await click(".instance-parent");
    if (
      detail() !== "child c1" ||
      host.querySelector<HTMLButtonElement>(".agent-monitor .ui-select")
        ?.value !== first.key ||
      document.activeElement !== one(".instance-detail")
    )
      throw new Error("monitor_parent_context");
    await chooseLeaf();
    await render({
      conversation: { ...nested, instances: [main, branch, later] },
    });
    if (
      detail() !== "nested leaf" ||
      one(".instance-parent") ||
      !one(".instance-detail")?.textContent?.includes("Unverified parent")
    )
      throw new Error("monitor_parent_clipped");
  } finally {
    root.unmount();
    host.remove();
  }
}
