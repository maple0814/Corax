import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import { defaultPolicy, type ModelOption } from "@corax/protocol";
import { initialConversationState } from "../src/app/conversation-state.js";
import { ConversationView } from "../src/components/ConversationView.js";
import { useThreadModel } from "../src/features/workbench/use-thread-model.js";
import { translate } from "../src/i18n/index.js";

// Vary one owner field at a time without mutating a real project's settings.
export async function verifyModelReconnect(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("catalog_fixture_scope");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const changes = ["catalog", "runner", "workspace", "rebuilt", "close"];
  let unexpected = 0;
  const none = () => {
    unexpected++;
  };
  const runner: Parameters<typeof useThreadModel>[0] = {
    connectionGuard: () => () => true,
    command: async (cmd) => {
      if (cmd.type !== "session.status" || cmd.sessionId !== "active") none();
      return {
        version: 1,
        kind: "result",
        requestId: "fixture",
        ok: true,
        sessionId: "active",
        threadId: "logical",
        nativeSelection: { id: "registered", effort: "low" },
      };
    },
  };
  function Form({ mode, phase }: { mode: string; phase: number }) {
    const change = phase === 2 ? mode : "";
    const online = phase !== 1;
    const conversation = {
      ...initialConversationState,
      sessionId: "active",
      threadId: "logical",
      rebuiltAt: change === "rebuilt" ? "2026-12-24T00:00:00Z" : undefined,
      lastCloseEvent: change === "close" ? "closed" : undefined,
    };
    const model = useThreadModel(
      runner,
      change === "workspace" ? "b" : "a",
      change === "runner" ? "second" : "first",
      online,
      conversation,
    );
    const option: ModelOption = {
      id: "registered",
      name: "registered",
      efforts: change === "catalog" ? ["low"] : ["low", "high"],
      defaultEffort: "low",
      isDefault: true,
    };
    return h(
      "section",
      { "data-phase": phase },
      h("button", {
        type: "button",
        onClick: () =>
          model.setModelSelection({ id: option.id, effort: "high" }),
      }),
      h(ConversationView, {
        ...model,
        conversation,
        language: "zh-CN",
        t: (key) => translate("zh-CN", key),
        main: "codex",
        policy: defaultPolicy,
        draft: "retained draft",
        models: [option],
        runnerReady: online,
        replaying: false,
        busy: false,
        canStop: false,
        searchQuery: "",
        searchOpen: false,
        promptsOpen: false,
        promptDisabled: true,
        setDraft: none,
        sendTurn: async () => none(),
        stopTurn: async () => none(),
        respondToApproval: async () => none(),
        respondToUserInput: async () => ({
          version: 1 as const,
          kind: "result" as const,
          requestId: "test-user-input",
          ok: true,
        }),
        reviewPlan: async () => {
          none();
          return false;
        },
        onWorkspace: none,
        onPrompts: none,
        onContext: none,
        onClearSearch: none,
        onSearchChange: none,
      }),
    );
  }
  const render = (phase: number) =>
    root.render(changes.map((mode) => h(Form, { key: mode, mode, phase })));
  const all = (selector: string) =>
    host.querySelectorAll(selector).length === changes.length;
  const low =
    '.model-picker-button[aria-label*="当前对话模型"][aria-label*="low"]';
  const high =
    '.model-picker-button[aria-label*="下次发送时使用"][aria-label*="high"]';
  try {
    render(0);
    await wait("catalog_initial", () => all(low));
    host
      .querySelectorAll<HTMLButtonElement>("[data-phase] > button")
      .forEach((b) => b.click());
    await wait(
      "catalog_chosen",
      () => all(high) && all(".send-button:enabled"),
    );
    render(1);
    await wait(
      "catalog_offline",
      () => all(".send-button:disabled") && all(high),
    );
    render(2);
    const cancel = () =>
      host.querySelector<HTMLButtonElement>(
        '.composer-routing[role="alert"] button',
      );
    await wait(
      "catalog_return",
      () =>
        cancel() && host.querySelectorAll(low).length === changes.length - 1,
    );
    const first = host.firstElementChild!;
    if (
      !first.querySelector(high) ||
      !first.querySelector(".send-button:disabled") ||
      host.querySelectorAll(".send-button:disabled").length !== 1
    )
      throw new Error("catalog_obsolete_send");
    cancel()!.click();
    await wait(
      "catalog_reset",
      () => all(low) && !cancel() && all(".send-button:enabled"),
    );
    if (
      unexpected ||
      [...host.querySelectorAll("textarea")].some(
        (el) => el.value !== "retained draft",
      )
    )
      throw new Error("catalog_unexpected_action");
  } finally {
    root.unmount();
    host.remove();
  }
}
