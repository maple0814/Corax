import { createElement as h, Fragment, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { useRunnerConversation } from "../src/app/use-conversation.js";
import { Sidebar } from "../src/components/Sidebar.js";
import {
  translate,
  type Language,
  type TranslationKey,
} from "../src/i18n/index.js";
import { handoffForm } from "./handoff-options-window.js";
import { known } from "./local-model-recovery-client.js";
import {
  OldestClient,
  oldest,
  latest,
  retired,
} from "./oldest-recovery-client.js";

export async function verifyOldestRecovery(
  wait: (key: string, when: () => unknown) => Promise<void>,
  committed: () => void,
  language: Language,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("oldest_debug_scope");
  const runner = new OldestClient();
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;inset:0;display:flex;z-index:10000";
  document.body.append(host);
  const root = createRoot(host);
  const t = (key: TranslationKey) => translate(language, key);
  const unexpected = () => {
    throw Error("oldest_action");
  };
  let api!: ReturnType<typeof useRunnerConversation>;
  function Form() {
    const value = useRunnerConversation(runner);
    useLayoutEffect(() => {
      api = value;
      committed();
    });
    return h(
      Fragment,
      null,
      h(Sidebar, {
        language,
        t,
        workspace: { path: runner.workspace, name: "workspace" },
        conversation: value.conversation,
        sessions: value.sessions,
        sessionPage: value.sessionPage,
        onMoreSessions: value.loadMoreSessions,
        onSearchMessages: value.searchMessages,
        connection: {
          tone: "ready",
          label: "online",
          detail: "localBridgeConnected",
        },
        open: true,
        compact: true,
        busy: value.isBusy,
        width: 264,
        setWidth: () => {},
        onToggle: unexpected,
        onNew: unexpected,
        onSelectSession: value.openSession,
        onSettings: unexpected,
        onProjectSettings: unexpected,
        onSelectWorkspace: unexpected,
      }),
      handoffForm(value, language),
    );
  }
  const one = (selector: string) =>
    host.querySelector<HTMLButtonElement>(selector);
  const rows = () => host.querySelectorAll<HTMLButtonElement>(".thread-item");
  const warning = () =>
    one(
      '[data-testid="composer-routing"][data-routing-state="model-unavailable"]',
    );
  const partial = () =>
    one(".message-incomplete")?.textContent === t("replyUnconfirmed") &&
    one(".message-incomplete")
      ?.closest("article")
      ?.querySelector(".message-body")?.textContent === "unfinished";
  const draft = "continue the oldest conversation";
  const scratch = "keep this draft in the recent group";
  try {
    root.render(h(Form));
    await wait(
      "oldest_recent",
      () =>
        api?.runnerState === "ready" &&
        api.conversation.sessionId === latest &&
        api.models.length &&
        rows().length === 5,
    );
    api.setDraft(scratch);
    await wait("oldest_recent_draft", () => api.draft === scratch);
    for (let n = 25; n <= 145; n += 20) {
      const more = one(".history-pagination button:enabled");
      if (more?.textContent !== t("showMoreSessions"))
        throw Error("oldest_more");
      more.click();
      await wait(
        "oldest_expand_" + n,
        () => !api.sessionPage.busy && rows().length === n,
      );
    }
    if (
      api.sessionPage.more ||
      api.sessions[144]?.id !== oldest ||
      new Set(api.sessions.map((r) => r.id)).size !== 145 ||
      runner.pages.requests.filter((request) => request.type === "session.list")
        .length !== 8
    )
      throw Error("oldest_pages");
    rows()[144].click();
    await wait(
      "oldest_retired",
      () =>
        api.runnerState === "ready" &&
        api.conversation.sessionId === oldest &&
        api.threadModel?.id === retired.id &&
        partial(),
    );
    if (api.draft || runner.cursors.join() !== "0,8" || api.modelSelection)
      throw Error("oldest_stale_draft");
    api.setDraft(draft);
    await wait(
      "oldest_blocked",
      () =>
        api.draft === draft &&
        warning()?.textContent?.includes(t("modelChoiceUnavailable")) &&
        one(".send-button:disabled"),
    );
    await api.sendTurn(draft);
    if (runner.sends.length || api.draft !== draft)
      throw Error("oldest_implicit");
    one(".model-picker-button")!.click();
    const option = '.model-picker-option[title="' + known.id + '"]';
    await wait("oldest_menu", () => one(option));
    one(option)!.click();
    await wait(
      "oldest_selected",
      () =>
        api.modelSelection?.id === known.id &&
        !warning() &&
        one(".send-button:enabled"),
    );
    if (runner.sends.length || api.draft !== draft || !partial())
      throw Error("oldest_premature");
    one(".send-button:enabled")!.click();
    const finished = () =>
      api.conversation.sessionId === oldest &&
      api.conversation.threadId === "thread-" + oldest &&
      api.conversation.turnStatus === "completed" &&
      api.conversation.messages.at(-1)?.text === "continued" &&
      api.threadModel?.id === known.id &&
      partial() &&
      !api.draft &&
      !api.isBusy;
    await wait(
      "oldest_completed",
      () =>
        finished() &&
        api.sessions[0]?.id === oldest &&
        rows()[0]?.getAttribute("aria-current") === "page",
    );
    rows()[1].click();
    await wait(
      "oldest_leave",
      () =>
        api.conversation.sessionId === latest &&
        api.draft === scratch &&
        !one(".message-incomplete") &&
        api.runnerState === "ready",
    );
    rows()[0].click();
    await wait("oldest_again", () => finished() && api.runnerState === "ready");
    if (
      Number(runner.sends.length) !== 1 ||
      runner.sends[0].text !== draft ||
      runner.unexpected.length ||
      runner.opened.join() !== [latest, oldest, latest, oldest].join() ||
      runner.cursors.join() !== "0,8,0,8" ||
      rows().length !== 145 ||
      api.conversation.messages.filter((m) => m.text === draft).length !== 1
    )
      throw Error("oldest_replay_mismatch");
  } finally {
    root.unmount();
    host.remove();
  }
}
