// Mounted only inside the isolated continuity smoke after the three real UI sends.
import {
  ReadingContext,
  type Reading,
} from "../src/features/sessions/use-resume-state.js";
import { createElement as h } from "react";
import { createRoot } from "react-dom/client";
import {
  initialConversationState,
  type ConversationMessage,
} from "../src/app/conversation-state.js";
import { ConversationView } from "../src/components/ConversationView.js";
import { translate, type Language } from "../src/i18n/index.js";

type Wait = (
  name: string,
  predicate: () => unknown,
  ms?: number,
) => Promise<void>;
const rows: ConversationMessage[] = Array.from({ length: 256 }, (_, i) => ({
  id: `history-${i}`,
  role: i % 2 ? "assistant" : "user",
  text:
    `[${i}] ` +
    (i % 2
      ? "回调重试时保留处理结果。A duplicate callback must not update the ledger twice. ".repeat(
          3,
        )
      : "How should retries work?"),
}));

export async function verifyLongTranscript(wait: Wait) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("transcript_scope");
  const host = document.createElement("div");
  host.style.cssText =
    "position:fixed;inset:0 auto 0 0;width:920px;display:flex;container:work / inline-size;background:var(--color-surface);z-index:1000";
  document.body.append(host);
  const root = createRoot(host);
  let unexpected = 0;
  const none = () => {
    unexpected++;
  };
  const draft = "Unsent callback note";
  const one = (selector: string) => host.querySelector<HTMLElement>(selector);
  const viewport = () => one(".transcript")!;
  const count = () => host.querySelectorAll("article.message").length;
  const target = () =>
    host.querySelectorAll<HTMLElement>("article.message")[127];
  const offset = () =>
    target().getBoundingClientRect().top -
    viewport().getBoundingClientRect().top;
  let bookmark: Reading["initial"] = { point: null, seen: 0 };
  const save: Reading["save"] = (point, seen) => {
    bookmark = { point, seen };
  };
  function render(
    extra = 0,
    query = "",
    sessionId = "long-a",
    language: Language = "en-US",
    source = rows,
  ) {
    const messages = extra
      ? [
          ...source,
          {
            id: "tail",
            role: "assistant" as const,
            text: "streaming tail\n".repeat(extra),
            streaming: true,
          },
        ]
      : source;
    root.render(
      h(
        ReadingContext,
        {
          value:
            sessionId === "long-a"
              ? { initial: bookmark, through: 257, save }
              : undefined,
        },
        h(ConversationView, {
          conversation: { ...initialConversationState, sessionId, messages },
          t: (key) => translate(language, key),
          language,
          draft,
          searchQuery: query,
          searchOpen: !!query,
          runnerReady: true,
          replaying: false,
          busy: false,
          canStop: false,
          models: [],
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
          setModelSelection: none,
          onWorkspace: none,
          onPrompts: none,
          onContext: none,
          onClearSearch: none,
          onSearchChange: none,
        }),
      ),
    );
  }
  const pinned = () =>
    Math.abs(viewport().scrollTop) < 2 && !one(".jump-latest");
  async function readMiddle() {
    viewport().scrollTop += offset() + 10;
    viewport().dispatchEvent(new Event("scroll"));
    await wait(
      "history_middle",
      () => one(".jump-latest") && Math.abs(offset() + 10) <= 2,
    );
  }
  // Markdown consumes the last line break; check every rendered line instead.
  const tail = () => one('[data-message-id="tail"] .message-body')?.textContent;
  const stayed = () =>
    count() === 257 && one(".jump-latest") && Math.abs(offset() + 10) <= 2;
  try {
    render();
    await wait("long_initial", () => count() === 256 && pinned());
    await readMiddle();
    render(2);
    await wait("history_append", stayed, 3000);
    render(48);
    await wait(
      "history_stream",
      () => tail() === "streaming tail\n".repeat(48).trimEnd() && stayed(),
      3000,
    );
    render(48, "absent_callback_example");
    await wait(
      "history_empty",
      () => one(".no-search-results") && !one(".jump-latest"),
    );
    render(48, "[42]");
    await wait(
      "history_one",
      () => count() === 1 && one("mark")?.textContent === "[42]",
    );
    render(48);
    await wait("history_back", stayed, 3000);
    for (const [name, width] of [
      ["narrow", 320],
      ["medium", 768],
      ["wide", 920],
    ] as const) {
      host.style.width = width + "px";
      await wait(
        "history_width_" + name,
        () => Math.abs(viewport().getBoundingClientRect().width - width) <= 1,
        3000,
      );
      try {
        await wait("history_position_" + name, stayed, 3000);
      } catch {
        const difference = offset() + 10;
        const cause = pinned()
          ? "latest"
          : Math.abs(difference) < 10
            ? "rounding"
            : difference < 0
              ? "above"
              : "below";
        throw new Error("history_" + name + "_" + cause);
      }
    }
    one(".jump-latest")!.click();
    await wait("history_latest", pinned);
    render(64);
    await wait(
      "history_follow",
      () => tail() === "streaming tail\n".repeat(64).trimEnd() && pinned(),
    );
    await readMiddle();
    const first = viewport();
    render(0, "", "long-b");
    await wait(
      "history_reset",
      () => count() === 256 && viewport() !== first && pinned(),
    );
    if (bookmark.point?.id !== "history-127") throw Error("bookmark_scope");
    render(48);
    await wait("history_remount_position", stayed, 3000);
    const partials: ConversationMessage[] = [
      "replyStopped",
      "replyUnconfirmed",
      "replyFailed",
    ].map((key, i) => ({
      id: "part-" + i,
      role: "assistant",
      text: "fragment-" + i,
      incomplete: key as ConversationMessage["incomplete"],
    }));
    for (const lang of ["zh-CN", "en-US"] as const) {
      host.style.width = "320px";
      render(0, "", "partial", lang, partials);
      await wait(
        "partial_labels_" + lang,
        () =>
          count() === 3 &&
          partials.every((row, i) => {
            const article = one('[data-message-id="part-' + i + '"]');
            const label = article?.querySelector<HTMLElement>(
              ".message-incomplete[role=status]",
            );
            return (
              label &&
              label.textContent === translate(lang, row.incomplete!) &&
              label.getBoundingClientRect().width > 0 &&
              article?.querySelector(".message-body")?.textContent ===
                row.text &&
              viewport().scrollWidth <= viewport().clientWidth + 1
            );
          }),
      );
      render(0, "fragment-1", "partial", lang, partials);
      await wait(
        "partial_search_" + lang,
        () =>
          count() === 1 &&
          one("mark")?.textContent === "fragment-1" &&
          one(".message-incomplete")?.textContent ===
            translate(lang, "replyUnconfirmed"),
      );
      render(0, translate(lang, "replyStopped"), "partial", lang, partials);
      await wait("partial_no_meta_" + lang, () => one(".no-search-results"));
      render(0, "", "other", lang, [rows[1]]);
      await wait(
        "partial_other_" + lang,
        () => count() === 1 && !one(".message-incomplete"),
      );
      render(0, "", "partial", lang, partials);
      await wait(
        "partial_return_" + lang,
        () => host.querySelectorAll(".message-incomplete").length === 3,
      );
    }
    const liveMarkdown: ConversationMessage = {
      id: "markdown-stream",
      role: "assistant",
      text: "## 正在生成",
      streaming: true,
    };
    render(0, "", "markdown-live", "zh-CN", [liveMarkdown]);
    await wait(
      "markdown_live_first_delta",
      () =>
        one('[data-message-id="markdown-stream"] h2')?.textContent ===
        "正在生成",
    );
    render(0, "", "markdown-live", "zh-CN", [
      { ...liveMarkdown, text: "## 完成\n\n**逐 token 渲染**" },
    ]);
    await wait(
      "markdown_live_updated_delta",
      () =>
        one('[data-message-id="markdown-stream"] h2')?.textContent === "完成" &&
        one('[data-message-id="markdown-stream"] strong')?.textContent ===
          "逐 token 渲染",
    );
    if (unexpected || host.querySelector("textarea")?.value !== draft)
      throw new Error("history_unexpected_action");
  } finally {
    root.unmount();
    host.remove();
  }
}
