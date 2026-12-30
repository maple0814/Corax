import { createElement as h, createRef, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { useRunnerConversation } from "../src/app/use-conversation.js";
import { StopRunner, deny, reply } from "./run-stop-runner.js";
import { ConversationView } from "../src/components/ConversationView.js";
import type { ModalHandle } from "../src/components/ui/Modal.js";
import { AgentMonitor } from "../src/features/workbench/AgentMonitor.js";
import { PreferencesContext } from "../src/features/preferences/runtime.js";
import { defaultPreferences } from "../src/features/preferences/model.js";
import {
  translate,
  type Language,
  type TranslationKey,
} from "../src/i18n/index.js";

type Wait = (key: string, predicate: () => unknown) => Promise<void>;
export async function verifyRunStop(wait: Wait) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("stop_scope");
  for (const language of ["zh-CN", "en-US"] as const) {
    await exercise(wait, language, true);
    await exercise(wait, language, false);
  }
}
async function exercise(wait: Wait, language: Language, accepted: boolean) {
  const runner = new StopRunner();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let api!: ReturnType<typeof useRunnerConversation>;
  const commandDialog = createRef<ModalHandle>();
  const t = (key: TranslationKey) => translate(language, key);
  const none = () => {};
  function Form() {
    const value = useRunnerConversation(runner);
    useLayoutEffect(() => {
      api = value;
    });
    const {
      conversation,
      runnerState,
      canStop,
      stopTurn,
      isBusy: busy,
      intervene,
    } = value;
    const ready = runnerState === "ready";
    return h(
      PreferencesContext.Provider,
      {
        value: {
          ...defaultPreferences,
          general: { ...defaultPreferences.general, confirmStop: true },
        },
      },
      h(ConversationView, {
        commandDialog,
        conversation,
        language,
        t,
        main: "codex",
        draft: "",
        searchQuery: "",
        searchOpen: false,
        runnerReady: ready,
        replaying: false,
        busy,
        canStop,
        models: [],
        promptsOpen: false,
        promptDisabled: true,
        setDraft: none,
        sendTurn: async () => none(),
        stopTurn,
        respondToApproval: async () => none(),
        respondToUserInput: async () => ({
          version: 1 as const,
          kind: "result" as const,
          requestId: "test-user-input",
          ok: true,
        }),
        reviewPlan: async () => false,
        setModelSelection: none,
        onWorkspace: none,
        onPrompts: none,
        onContext: none,
        onClearSearch: none,
        onSearchChange: none,
        onCommandPanel: none,
      }),
      h(AgentMonitor, {
        conversation,
        language,
        t,
        api: { connected: ready, threshold: 80, intervene },
        selected: "run:a:1",
        select: none,
        contextOnly: false,
      }),
    );
  }
  const button = (selector: string) =>
    host.querySelector<HTMLButtonElement>(selector)!;
  const main = () => button(".is-stop");
  let menu!: HTMLElement;
  const openCommand = () => {
    flushSync(() => commandDialog.current?.showModal());
    const open = host.querySelectorAll<HTMLElement>(".corax-commands");
    if (open.length !== 1) throw Error("stop_menu_scope");
    menu = open[0];
  };
  const command = () => menu.querySelector<HTMLButtonElement>(".command-stop")!;
  const closeCommand = () =>
    flushSync(() =>
      menu.querySelector<HTMLButtonElement>("header button")!.click(),
    );
  const action = () => button(".attempt-actions button");
  const notice = () =>
    host.querySelector('.composer-routing[role="status"]')?.textContent;
  const sent = () => runner.sent.length;
  try {
    root.render(h(Form));
    await wait("stop_controls", () => api?.canStop && main() && action());
    flushSync(() => main().click());
    if (main().title !== t("stopAgain") || sent()) throw Error("stop_early");
    const stale = api;
    const armed = main();
    flushSync(() => api.reconnect());
    await wait("stop_ready", () => armed !== main() && api.canStop);
    if (main().title === t("stopAgain")) throw Error("stop_stale_arm");
    void stale.stopTurn();
    if (sent()) throw Error("stop_old_connection");
    openCommand();
    flushSync(() => command().click());
    if (command().title !== t("stopAgain") || sent())
      throw Error("stop_menu_early");
    const prior = api;
    flushSync(() => {
      command().click();
      void prior.stopTurn();
    });
    await wait("stop_sending", () => notice() === t("runStop_sending"));
    // canStop changed: the old command panel and its armed state were retired.
    openCommand();
    const run = prior.conversation.activeRun!;
    await prior.intervene({
      type: "attempt.retry",
      sessionId: "s",
      revisionId: run.revisionId,
      hash: run.hash,
      runId: run.runId,
      stepId: "a",
      attempt: 1,
    });
    if (
      sent() !== 1 ||
      !main().disabled ||
      !command().disabled ||
      action() ||
      runner.unexpected
    )
      throw Error(
        [
          "stop_unlocked",
          sent(),
          main().disabled,
          command().disabled,
          !!action(),
          runner.unexpected,
        ].join("_"),
      );
    closeCommand();
    runner.settle!(deny);
    await wait(
      "stop_refused",
      () => notice() === t("runStop_refused") && api.canStop && action(),
    );
    void prior.stopTurn();
    flushSync(() => main().click());
    if (sent() !== 1) throw Error("stop_rearm");
    flushSync(() => main().click());
    if (sent() !== 2) throw Error("stop_again");
    if (accepted) {
      runner.settle!({ ...reply, sessionId: "s" });
      await wait("stop_accepted", () => notice() === t("runStop_accepted"));
    } else {
      flushSync(() => api.reconnect());
      await wait(
        "stop_unknown",
        () => notice() === t("runStop_unknown") && api.runnerState === "ready",
      );
      runner.settle!(deny);
      await Promise.resolve();
    }
    openCommand();
    if (
      !menu
        .querySelector("p")
        ?.textContent?.includes(
          t(accepted ? "runStop_accepted" : "runStop_unknown"),
        )
    )
      throw Error("stop_menu_receipt");
    await api.stopTurn();
    if (
      !api.isBusy ||
      action() ||
      sent() !== 2 ||
      api.canStop ||
      !command().disabled ||
      !main().disabled ||
      api.failure ||
      api.conversation.workflows?.length
    )
      throw Error("stop_not_terminal");
    closeCommand();
    runner.post("run.fact", {
      runId: run.runId,
      revisionId: run.revisionId,
      hash: run.hash,
      index: 6,
      state: "cancelled",
    });
    await wait(
      "stop_ended",
      () => !api.isBusy && !main() && !api.conversation.runStop,
    );
    if (
      api.conversation.facts?.at(-1)?.state !== "cancelled" ||
      runner.unexpected ||
      api.failure ||
      sent() !== 2
    )
      throw Error("stop_receipts");
  } finally {
    runner.settle?.(deny);
    root.unmount();
    host.remove();
  }
}
