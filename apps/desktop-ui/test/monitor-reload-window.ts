import { isCoraxEvent } from "@corax/protocol";
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { conversationReducer } from "../src/app/conversation-reducer.js";
import {
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-state.js";
import { ActivityDrawer } from "../src/components/ActivityDrawer.js";
import { ConversationView } from "../src/components/ConversationView.js";
import { DeskContext, useSessionDesk } from "../src/features/desk/use-desk.js";
import { PreferencesContext } from "../src/features/preferences/runtime.js";
import { defaultPreferences } from "../src/features/preferences/model.js";
import { translate, type TranslationKey } from "../src/i18n/index.js";

// Two groups reuse the same turn id. Only the first reports children.
function replay(
  sessionId: string,
  parent: string,
  end?: "restart" | "complete" | "child",
) {
  const threadId = `local-${sessionId}`;
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId,
    threadId,
  };
  function emit(type: string, payload: Record<string, unknown>) {
    const seq = state.lastSequence + 1;
    const event = {
      version: 1,
      sessionId,
      threadId,
      seq,
      type,
      payload,
      eventId: `${sessionId}-${seq}`,
      occurredAt: new Date(seq * 1000).toISOString(),
      ...(type === "session.status" ? {} : { turnId: "shared" }),
      ...(type === "message.delta" ? { itemId: "response" } : {}),
      ...(type === "activity.updated" ? { itemId: "tool" } : {}),
    };
    if (!isCoraxEvent(event)) throw Error("monitor_invalid_event");
    state = conversationReducer(state, { type: "runner_event", event });
  }
  emit("turn.started", {
    source: "native",
    status: "running",
    nativeThread: parent,
    model: "same",
  });
  if (sessionId === "a") {
    const child = {
      version: 1,
      kind: "child",
      nativeThread: "child",
      nativeTurn: "one",
      parent,
      status: "running",
      model: "same",
    };
    const tool = {
      kind: "command",
      command: "fixture",
      truncated: false,
      exitCode: null,
      status: "running",
    };
    emit("activity.updated", tool);
    emit("agent.observed", child);
    emit("message.delta", { delta: "partial answer" });
    emit("agent.observed", {
      version: 1,
      kind: "usage",
      nativeThread: parent,
      nativeTurn: "shared",
      usage: { input: 85, total: 105, window: 100 },
    });
    emit("agent.observed", {
      version: 1,
      kind: "compacted",
      nativeThread: "child",
      nativeTurn: "one",
    });
    if (end === "complete" || end === "child")
      emit("agent.observed", { ...child, status: "completed" });
    if (end === "complete") {
      emit("activity.updated", { ...tool, status: "completed", exitCode: 0 });
      emit("turn.completed", { status: "completed" });
    }
    if (end === "restart") {
      emit("session.status", {
        status: "interrupted",
        reason: "runner_restart",
      });
      emit("agent.observed", { ...child, nativeTurn: "late" });
    }
  }
  return state;
}

export function verifyMonitorReload() {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("fixture_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const one = (selector: string) => host.querySelector<HTMLElement>(selector);
  const rows = () => [
    ...host.querySelectorAll<HTMLButtonElement>(".instance-entry"),
  ];
  const preferences = {
    ...defaultPreferences,
    general: {
      ...defaultPreferences.general,
      showEndedAgents: true,
      showNativeChildren: true,
    },
  };
  try {
    for (const language of ["zh-CN", "en-US"] as const) {
      const t = (key: TranslationKey) => translate(language, key);
      const unexpected = (): never => {
        throw Error("unexpected_monitor_action");
      };
      function Form({
        conversation,
        connected,
        replaying,
        panel,
      }: {
        conversation: ConversationUiState;
        connected: boolean;
        replaying: boolean;
        panel: "agents" | "activity" | "evidence";
      }) {
        const desk = useSessionDesk("/workspace", conversation);
        return h(
          DeskContext.Provider,
          { value: desk },
          h(ConversationView, {
            t,
            language,
            conversation,
            runnerReady: connected,
            replaying,
            busy: true,
            canStop: false,
            draft: "kept draft",
            models: [],
            searchQuery: "",
            searchOpen: false,
            promptsOpen: false,
            promptDisabled: true,
            setDraft: unexpected,
            sendTurn: unexpected,
            setModelSelection: unexpected,
            stopTurn: unexpected,
            respondToApproval: unexpected,
            respondToUserInput: async () => ({
              version: 1 as const,
              kind: "result" as const,
              requestId: "test-user-input",
              ok: true,
            }),
            reviewPlan: unexpected,
            onWorkspace: unexpected,
            onContext: unexpected,
            onPrompts: unexpected,
            onClearSearch: unexpected,
            onSearchChange: unexpected,
          }),
          h(ActivityDrawer, {
            workspace: "/workspace",
            panel,
            t,
            language,
            conversation,
            active: true,
            setPanel: unexpected,
            api: { connected, replaying, threshold: 80, intervene: unexpected },
          }),
        );
      }
      const render = (
        conversation: ConversationUiState,
        connected = true,
        replaying = false,
        panel: "agents" | "activity" | "evidence" = "agents",
      ) =>
        flushSync(() =>
          root.render(
            h(
              PreferencesContext.Provider,
              { value: preferences },
              h(Form, { conversation, connected, replaying, panel }),
            ),
          ),
        );
      const check = (
        target: string,
        count: number,
        status: "instance_running" | "instance_unknown" | "instance_completed",
        child = status,
      ) => {
        const selected = rows().filter(
          (r) => r.getAttribute("aria-pressed") === "true",
        );
        if (
          rows().length !== count ||
          selected.length !== 1 ||
          selected[0].querySelector("strong")?.textContent !==
            one(".instance-detail")?.getAttribute("aria-label") ||
          one(".instance-detail > small")?.textContent !== target ||
          !rows().every((r, i) =>
            r
              .querySelector("small")
              ?.textContent?.startsWith(t(i ? child : status)),
          ) ||
          one('.agent-monitor [role="note"]')?.textContent !==
            t("instanceObservationScope") ||
          one(".attempt-actions")
        )
          throw Error("monitor_reload_identity");
        if (
          count === 2 &&
          (!one(".turn-toggle")?.textContent?.endsWith(t(status)) ||
            !one(".turn-progress .desk-link span")?.textContent?.endsWith(
              t(child),
            ) ||
            host.querySelector("textarea")?.value !== "kept draft")
        )
          throw Error("monitor_transcript_" + status);
      };
      const live = replay("a", "parent");
      render(live);
      check("parent shared", 2, "instance_running");
      const alert = () => !!one(".context-alert-count");
      if (!alert() || host.querySelector("meter")?.value !== 85)
        throw Error("monitor_alert");
      render(live, true, true);
      check("parent shared", 2, "instance_unknown");
      if (
        alert() ||
        one("meter") ||
        one(".observation-sync")?.textContent !== t("observationSync") ||
        host.querySelector("textarea")?.placeholder !== t("runningDraft")
      )
        throw Error("monitor_replay");
      flushSync(() => rows()[1].click());
      check("child one", 2, "instance_unknown");
      const time = () => one(".usage-inspector time")?.getAttribute("datetime");
      const compacted = time();
      if (
        !compacted ||
        one(".usage-inspector > p")?.textContent !==
          t("contextCompactedNoSample")
      )
        throw Error("monitor_compact_gap");
      render(live);
      check("child one", 2, "instance_running");
      if (
        !alert() ||
        one(".observation-sync") ||
        time() !== compacted ||
        one(".usage-inspector > p")?.textContent !== t("contextCompacted")
      )
        throw Error("monitor_compact_live");
      render(live, false);
      check("child one", 2, "instance_unknown");
      const mixed = replay("a", "parent", "child");
      render(mixed, true, true);
      check("child one", 2, "instance_unknown", "instance_completed");
      const done = replay("a", "parent", "complete");
      flushSync(() => one(".turn-toggle")!.click());
      for (const panel of ["activity", "evidence"] as const) {
        for (const [conversation, connected, replaying, label] of [
          [mixed, true, true, "turnStateUnknown"],
          [mixed, true, false, "working"],
          [mixed, false, false, "turnStateUnknown"],
          [done, true, true, "activityCompleted"],
        ] as const) {
          render(conversation, connected, replaying, panel);
          for (const section of [".turn-progress", ".activity-list"]) {
            if (
              one(`${section} .execution-preview summary small`)
                ?.textContent !== t(label)
            )
              throw Error(
                "monitor_tool_" +
                  panel +
                  (section === ".turn-progress" ? "_body" : "_drawer"),
              );
          }
        }
      }
      render(done, true, true);
      check("child one", 2, "instance_completed");
      render(replay("b", "other"));
      check("other shared", 1, "instance_running");
      render(replay("a", "parent", "restart"));
      check("child one", 2, "instance_unknown");
      flushSync(() => one(".instance-filters .ui-check")!.click());
      if (
        rows().length ||
        one(".instance-detail") ||
        one('.agent-monitor [role="status"]')?.textContent !==
          t("instanceFiltered")
      )
        throw Error("monitor_ended_filter");
      flushSync(() => root.render(null));
      render(replay("a", "parent", "restart"));
      check("parent shared", 2, "instance_unknown");
      flushSync(() => rows()[1].click());
      check("child one", 2, "instance_unknown");
      flushSync(() => root.render(null));
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
