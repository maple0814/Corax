import { createElement, useLayoutEffect, useReducer, useRef } from "react";
import { createRoot } from "react-dom/client";
import { useSessionHistory } from "../src/app/use-session-history.js";
import { WindowSelection } from "../src/app/window-selection.js";
import { initialConversationState } from "../src/app/conversation-state.js";
import { conversationReducer } from "../src/app/conversation-reducer.js";
import { verifyMessageSearch } from "./message-search-window.js";
import { HistoryClient } from "./local-history-client.js";
import { Sidebar } from "../src/components/Sidebar.js";
import { translate, type Language } from "../src/i18n/index.js";
import { refreshHistoryForLiveEvent } from "../src/app/history-refresh.js";
import type { CoraxEvent, SessionStatus } from "@corax/protocol";

export async function verifyLocalHistory(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
  committed: () => void,
  language: Language,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("local_history_scope");
  const runner = new HistoryClient();
  const selection = new WindowSelection();
  const host = document.createElement("div");
  host.className = "local-history-fixture";
  host.style.cssText =
    "position:fixed;inset:0 auto 0 0;width:min(100vw,264px);z-index:10000";
  document.body.append(host);
  const root = createRoot(host);
  let api!: ReturnType<typeof useSessionHistory>;
  let clearSelection!: () => void;
  let opened: string | undefined;
  let failure = false;
  const previewSession = async () => "已提交代码。分支：feat/session-preview";
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  function Form() {
    const [conversation, dispatch] = useReducer(
      conversationReducer,
      initialConversationState,
    );
    const current = useRef(conversation);
    current.current = conversation;
    const value = useSessionHistory(
      runner,
      current,
      dispatch,
      () => {},
      () => {
        failure = true;
      },
      selection,
    );
    useLayoutEffect(() => {
      api = value;
      clearSelection = () => dispatch({ type: "runner_changed" });
      runner.onEvent((event, historical) => {
        void refreshHistoryForLiveEvent(
          event,
          historical,
          () => api.refreshSessions(),
          runner.connectionGuard(),
          () => {
            failure = true;
          },
        );
      });
      committed();
    });
    useLayoutEffect(() => {
      selection.remember(runner.workspace, conversation);
    }, [conversation]);
    return createElement(Sidebar, {
      key: runner.workspace,
      language,
      t,
      workspace: { path: runner.workspace, name: "workspace" },
      conversation,
      sessions: value.sessions,
      sessionPage: value.sessionPage,
      onMoreSessions: value.loadMoreSessions,
      onSearchMessages: value.searchMessages,
      onRenameSession: value.renameSession,
      sessionTitlesSupported: value.sessionTitlesSupported,
      connection: {
        tone: "ready",
        label: "online",
        detail: "localBridgeConnected",
      },
      open: true,
      compact: true,
      busy: false,
      width: 264,
      setWidth: () => {},
      onToggle: () => {},
      onNew: () => {
        throw new Error("unexpected_new_group");
      },
      onSelectSession: (id, thread) => {
        if (thread && thread !== `thread-${id}`)
          throw Error("wrong_lookup_thread");
        opened = id;
        void api.restore({ sessionId: id, threadId: `thread-${id}` });
      },
      onPreviewSession: previewSession,
      onSettings: () => {},
      onProjectSettings: () => {},
      onSelectWorkspace: () => {},
    });
  }
  const rows = () => host.querySelectorAll<HTMLButtonElement>(".thread-item");
  const labels = () =>
    Array.from(rows(), (row) => row.querySelector("strong")!.textContent ?? "");
  const button = (key: Parameters<typeof translate>[1]) =>
    [
      ...host.querySelectorAll<HTMLButtonElement>(".history-pagination button"),
    ].find((b) => b.textContent === t(key));
  const expect = (value: unknown, key: string) => {
    if (!value) throw new Error(key);
  };
  const reset = async (count: number) => {
    runner.count = count;
    runner.promoteTarget = false;
    api.invalidate();
    api.setSessions([]);
    root.render(createElement(Form));
    await api.refreshSessions();
    try {
      await wait(
        "local_rows_" + count,
        () =>
          rows().length === Math.min(5, count) &&
          api.sessions.length === Math.min(5, count) &&
          api.sessionPage.more === count > 5 &&
          (!count ||
            api.sessions[0]?.id ===
              `local-${String(count - 1).padStart(3, "0")}`),
      );
    } catch {
      throw new Error(
        `local_rows_${count}_actual_${rows().length}_state_${api.sessions.length}`,
      );
    }
  };
  const verifySessionPreview = async () => {
    const previewTarget = rows()[0]!;
    const boundsBeforeHover = previewTarget.getBoundingClientRect();
    expect(!previewTarget.disabled, "session_preview_trigger_disabled");
    const bounds = previewTarget.getBoundingClientRect();
    const point = {
      clientX: bounds.left + bounds.width / 2,
      clientY: bounds.top + bounds.height / 2,
    };
    previewTarget.dispatchEvent(
      new PointerEvent("pointerenter", {
        ...point,
        pointerType: "mouse",
      }),
    );
    previewTarget.dispatchEvent(
      new PointerEvent("pointerover", {
        ...point,
        bubbles: true,
        pointerType: "mouse",
      }),
    );
    previewTarget.dispatchEvent(
      new MouseEvent("mouseover", { ...point, bubbles: true }),
    );
    previewTarget.dispatchEvent(new MouseEvent("mouseenter", point));
    previewTarget.dispatchEvent(
      new MouseEvent("mousemove", { ...point, bubbles: true }),
    );
    previewTarget.dispatchEvent(
      new PointerEvent("pointermove", {
        ...point,
        bubbles: true,
        pointerType: "mouse",
      }),
    );
    await wait("session_preview_hover", () =>
      document.querySelector(".session-preview-card"),
    );
    await wait("session_preview_content", () =>
      document
        .querySelector(".session-preview-content")
        ?.textContent?.includes("feat/session-preview"),
    );
    const previewCard = document.querySelector<HTMLElement>(
      ".session-preview-card",
    );
    const boundsAfterHover = previewTarget.getBoundingClientRect();
    const styleAfterHover = getComputedStyle(previewTarget);
    expect(
      previewCard?.textContent?.includes("feat/session-preview"),
      "session_preview_missing_latest_reply",
    );
    expect(
      !!previewTarget.querySelector("time") &&
        previewTarget.querySelector("time")!.getBoundingClientRect().width > 0,
      "session_preview_hid_row_time",
    );
    expect(
      boundsAfterHover.width === boundsBeforeHover.width &&
        boundsAfterHover.height === boundsBeforeHover.height &&
        styleAfterHover.transform === "none" &&
        styleAfterHover.transitionDuration === "0s",
      "session_row_resized_on_hover",
    );
  };
  try {
    root.render(createElement(Form));
    await wait("local_mount", () => api);
    await reset(0);
    expect(!button("showMoreSessions"), "empty_history_more");
    await reset(5);
    expect(!button("showMoreSessions"), "five_history_more");
    await verifySessionPreview();
    await reset(0);
    await reset(2);
    api.setSessions((previous) => {
      const target = previous.find((session) => session.id === "local-000");
      if (!target) throw new Error("missing_history_target");
      return previous.map((session) =>
        session.id === target.id
          ? { ...session, importedTitle: "Imported target" }
          : session,
      );
    });
    await wait(
      "message_created_before",
      () =>
        api.sessions[1]?.id === "local-000" &&
        rows()[1]?.querySelector("strong")?.textContent ===
          `Imported target · ${t("conversation")} 2`,
    );
    const beforeTitles = labels();
    const beforeListRequests = runner.requests.filter(
      (request) => request.type === "session.list",
    ).length;
    runner.promoteTarget = true;
    const messageCreated: CoraxEvent = {
      version: 1,
      eventId: "message-created-history-order",
      seq: 1,
      type: "message.created",
      sessionId: "local-000",
      threadId: "thread-local-000",
      occurredAt: "2026-12-25T00:00:01.000Z",
      payload: {
        messageId: "message-history-order",
        role: "user",
        text: "live message",
      },
    };
    runner.emitLive(messageCreated);
    await wait(
      "message_created_refresh",
      () =>
        api.sessions[0]?.id === "local-000" &&
        runner.requests.filter((request) => request.type === "session.list")
          .length ===
          beforeListRequests + 1,
    );
    expect(
      rows()[0]?.querySelector("strong")?.textContent === beforeTitles[1] &&
        rows()[1]?.querySelector("strong")?.textContent === beforeTitles[0],
      "message_created_reordered_history",
    );
    expect(
      runner.events.length === 1 &&
        runner.events[0]?.type === "message.created",
      "message_created_waited_for_turn",
    );
    await reset(6);
    const more = button("showMoreSessions")!;
    const bounds = more.getBoundingClientRect();
    expect(
      bounds.width > 0 &&
        bounds.left >= 0 &&
        bounds.right <= innerWidth + 1 &&
        bounds.top >= 0 &&
        bounds.bottom <= innerHeight + 1,
      "history_button_outside_window",
    );
    expect(
      more.contains(
        document.elementFromPoint(
          bounds.left + bounds.width / 2,
          bounds.top + bounds.height / 2,
        ),
      ),
      "history_button_obscured",
    );
    expect(
      host.querySelector("nav")?.getAttribute("aria-label") === t("navigation"),
      "history_navigation_language",
    );
    rows()[0].focus();
    rows()[0].dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "ArrowDown",
        bubbles: true,
        cancelable: true,
      }),
    );
    expect(document.activeElement === rows()[1], "history_keyboard_navigation");
    const search = host.querySelector<HTMLInputElement>(".history-filter")!;
    const filter = (text: string) => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(search, text);
      search.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const empty = () =>
      host.querySelector(".sidebar-empty-history")?.textContent;
    const arrow = (key: string, init: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
      });
      document.activeElement!.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const listed = runner.requests.length;
    search.focus();
    filter("＃６");
    await wait("history_exact_unloaded", () => rows().length === 0 && empty());
    expect(
      empty() === t("noLoadedMatches") &&
        !arrow("ArrowDown", { isComposing: true }) &&
        !arrow("ArrowDown", { shiftKey: true }) &&
        document.activeElement === search,
      "history_ime_or_modifier",
    );
    expect(
      arrow("ArrowDown") &&
        document.activeElement === more &&
        arrow("ArrowUp") &&
        document.activeElement === search,
      "history_empty_to_more",
    );
    runner.failedTarget = true;
    filter(t("sessionFailed"));
    await wait("history_filter_pending", () => rows().length === 0 && empty());
    expect(
      empty() === t("noLoadedMatches") &&
        runner.requests.length === listed &&
        button("showMoreSessions") === more &&
        !more.disabled,
      "history_filter_incomplete_scope",
    );
    expect(
      arrow("ArrowDown") && document.activeElement === more,
      "history_page_focus",
    );
    more.click();
    await wait(
      "history_filter_older",
      () => rows().length === 1 && !api.sessionPage.more,
    );
    expect(
      !empty() &&
        runner.requests.length === listed + 1 &&
        rows()[0].querySelector("strong")?.textContent ===
          `${t("conversation")} 6`,
      "history_filter_older_identity",
    );
    expect(
      document.activeElement === rows()[0] &&
        arrow("ArrowUp") &&
        document.activeElement === search,
      "history_page_result_focus",
    );
    api.setSessions((list) =>
      list.map((row, i) =>
        i === 5
          ? { ...row, importedTitle: "Café 支付" }
          : i === 2
            ? { ...row, importedTitle: "CAFE\u0301 对账 #6" }
            : row,
      ),
    );
    for (const [value, expected] of [
      ["Cafe\u0301  支付", "Café 支付"],
      ["CAFÉ 对账", "CAFE\u0301 对账"],
      ["#6", "Café 支付"],
      ["＃６", "Café 支付"],
    ]) {
      filter(value);
      await wait(
        "history_normalized",
        () => rows().length === 1 && labels()[0].startsWith(expected),
      );
      expect(
        runner.requests.length === listed + 1 && !opened,
        "history_lookup_dispatched",
      );
    }
    filter("nonexistent-filter");
    await wait(
      "history_filter_exhausted",
      () => empty() === t("noMatchingSessions"),
    );
    expect(
      !button("showMoreSessions") && runner.requests.length === listed + 1,
      "history_filter_exhausted_request",
    );
    host.querySelector<HTMLButtonElement>(".clear-thread-filter")!.click();
    runner.failedTarget = false;
    await wait("six_rows", () => rows().length === 6);
    rows()[5].click();
    await wait(
      "local_open",
      () => !!host.querySelector('[aria-current="page"]'),
    );
    expect(opened === "local-000", "older_history_identity");
    const open = runner.requests.find((c) => c.type === "session.open");
    expect(
      open?.type === "session.open" && open.historySource === "corax",
      "older_history_source",
    );
    const before = runner.requests.length;
    const titles = labels();
    const states: Record<string, SessionStatus> = {
      "local-001": "start_unknown",
      "local-002": "starting",
      "local-003": "interrupt_requested",
    };
    api.setSessions((sessions) =>
      sessions.map((session) => ({
        ...session,
        status: states[session.id] ?? "running",
      })),
    );
    await wait(
      "six_active",
      () => host.querySelectorAll(".thread-notice").length === 6,
    );
    button("collapseSessions")!.focus();
    button("collapseSessions")!.click();
    await wait("collapsed_five", () => rows().length === 5);
    expect(
      document.activeElement === button("showMoreSessions"),
      "history_return_to_more",
    );
    const activity = () =>
      host.querySelector('.history-pagination [role="status"]:not([id])');
    const earlier = () => host.querySelector("#earlier-current-thread");
    expect(
      !host.querySelector(".thread-item[aria-current]") &&
        labels().join() === titles.slice(0, 5).join() &&
        earlier()?.textContent === t("deskHiddenCurrent") &&
        button("showMoreSessions")?.getAttribute("aria-describedby") ===
          earlier()?.id &&
        activity()?.textContent ===
          t("deskHiddenActivity").replace("{count}", "1"),
      "collapsed_active_selection",
    );
    button("showMoreSessions")!.click();
    await wait("cached_six", () => rows().length === 6);
    expect(
      !activity() &&
        !earlier() &&
        rows()[5].getAttribute("aria-current") === "page" &&
        rows()[4].querySelector(".thread-notice")?.textContent ===
          t("deskUnknown"),
      "expanded_activity_missing",
    );
    for (const [key, indices] of [
      ["deskUnknown", [4]],
      ["sessionRunning", [0, 1, 2, 3, 5]],
      ["turnStarting", [3]],
      ["stopRequested", [2]],
    ] as const) {
      filter(t(key));
      await wait(
        "notice_filter_" + key,
        () => search.value === t(key) && (rows().length !== 6 || !!empty()),
      );
      expect(
        labels().join() === indices.map((i) => titles[i]).join(),
        "notice_matches_" + key,
      );
      filter("");
      await wait(
        "notice_clear",
        () =>
          rows().length === 6 &&
          rows()[5].getAttribute("aria-current") === "page",
      );
    }
    expect(runner.requests.length === before, "expand_reloaded_cache");
    runner.count = 12;
    await api.refreshSessions();
    await wait("new_head", () => api.sessions[0]?.id === "local-011");
    expect(button("showMoreSessions"), "missing_history_gap_cursor");
    button("showMoreSessions")!.click();
    await wait(
      "bridged_six",
      () => rows().length === 12 && !api.sessionPage.busy,
    );
    expect(
      !api.sessionPage.more &&
        api.sessions.every(
          (s, i) => s.id === `local-${String(11 - i).padStart(3, "0")}`,
        ) &&
        rows()[11].getAttribute("aria-current") === "page" &&
        rows()[11].querySelector("strong")?.textContent === titles[5] &&
        runner.requests.length === before + 2,
      "history_gap_identity_or_order",
    );
    button("collapseSessions")!.click();
    await wait("bridged_collapsed", () => rows().length === 5);
    expect(
      !host.querySelector(".thread-notice, .thread-item[aria-current]") &&
        earlier() &&
        activity()?.textContent ===
          t("deskHiddenActivity").replace("{count}", "6"),
      "older_activity_displaced_recent",
    );
    // The six-row case left local-000 open. Start from the new conversation
    // view so that selecting the oldest row must actually issue a local open.
    clearSelection();
    opened = undefined;
    await reset(145);
    await verifyMessageSearch(host, runner, wait, t);
    if (
      api.sessions.length !== 6 ||
      !api.sessionPage.firstPageOnly ||
      !api.sessionPage.more
    )
      throw new Error(
        `lookup_mutated_pages_${api.sessions.map((session) => session.id).join("-")}_${api.sessionPage.firstPageOnly}_${api.sessionPage.more}_${runner.requests
          .slice(before)
          .map((request) => request.type)
          .join("-")}`,
      );
    clearSelection();
    opened = undefined;
    await reset(145);
    runner.hold = true;
    runner.release = undefined;
    button("showMoreSessions")!.click();
    await wait("page_pending", () => runner.release && api.sessionPage.busy);
    const requests = runner.requests.length;
    for (let i = 0; i < 3; i++) await api.refreshSessions();
    await api.loadMoreSessions();
    expect(
      runner.requests.length === requests + 3 && api.sessionPage.busy,
      "refresh_released_page_lock",
    );
    runner.hold = false;
    runner.release!();
    await wait(
      "page_after_refresh",
      () => rows().length === 25 && !api.sessionPage.busy,
    );
    runner.failNext = true;
    rows()[24].focus();
    expect(
      arrow("ArrowDown") &&
        document.activeElement === button("showMoreSessions"),
      "history_last_to_more",
    );
    button("showMoreSessions")!.click();
    await wait("page_failed", () => !!host.querySelector('[role="alert"]'));
    expect(
      rows().length === 25 &&
        document.activeElement === button("showMoreSessions"),
      "page_failure_lost_rows",
    );
    button("showMoreSessions")!.click();
    await wait(
      "page_retried",
      () => rows().length === 45 && !api.sessionPage.failed,
    );
    expect(document.activeElement === rows()[25], "history_retry_focus");
    const previousPages = runner.requests.length;
    search.focus();
    filter("#145");
    await wait(
      "history_oldest_query",
      () => !rows().length && empty() === t("noLoadedMatches"),
    );
    expect(
      arrow("ArrowDown") &&
        document.activeElement === button("showMoreSessions"),
      "history_no_results_more",
    );
    runner.hold = true;
    runner.release = undefined;
    button("showMoreSessions")!.click();
    await wait(
      "history_wait_page",
      () => runner.release && api.sessionPage.busy,
    );
    search.focus();
    filter("#7");
    await wait("history_changed_query", () => rows().length === 1);
    runner.hold = false;
    runner.release!();
    await wait(
      "history_late_page",
      () => !api.sessionPage.busy && api.sessions.length === 65,
    );
    expect(
      document.activeElement === search &&
        labels()[0] === t("conversation") + " 7",
      "history_stole_search",
    );
    filter("#145");
    await wait("history_oldest_again", () => !rows().length && empty());
    arrow("ArrowDown");
    for (let i = 0; i < 4; i++) {
      const more = button("showMoreSessions")!;
      expect(document.activeElement === more, "history_intermediate_focus");
      more.click();
      await wait(
        "history_explicit_page",
        () => !api.sessionPage.busy && api.sessions.length === 85 + i * 20,
      );
    }
    expect(
      document.activeElement === rows()[0] &&
        rows().length === 1 &&
        labels()[0] === t("conversation") + " 145" &&
        runner.requests.length === previousPages + 5,
      "history_oldest_focus",
    );
    const opens = runner.requests.filter(
      (request) => request.type === "session.open",
    ).length;
    expect(!opened && !rows()[0].disabled, "history_oldest_already_open");
    rows()[0].click();
    await wait(
      "oldest_open",
      () => rows()[0].getAttribute("aria-current") === "page",
    );
    const openedRequests = runner.requests.filter(
      (request) => request.type === "session.open",
    );
    const lastOpen = openedRequests.at(-1);
    expect(
      opened === "local-000" &&
        openedRequests.length === opens + 1 &&
        lastOpen?.sessionId === "local-000" &&
        lastOpen.historySource === "corax",
      "oldest_history_identity",
    );
    search.focus();
    filter("");
    await wait("history_unfiltered", () => rows().length === 145);
    expect(!api.sessionPage.more && rows().length === 145, "history_128_limit");
    await api.refreshSessions();
    expect(!api.sessionPage.more, "refresh_rewound_exhausted_cursor");
    expect(
      rows()[144].getAttribute("aria-current") === "page",
      "history_restored_selection",
    );
    const recent = labels().slice(0, 5);
    button("collapseSessions")!.click();
    await wait("oldest_collapsed", () => rows().length === 5);
    expect(
      earlier() && !activity() && labels().join() === recent.join(),
      "oldest_displaced_recent",
    );
    await reset(145);
    runner.titlesSupported = false;
    runner.hold = true;
    runner.release = undefined;
    button("showMoreSessions")!.click();
    await wait(
      "old_project_pending",
      () => runner.release && api.sessionPage.busy,
    );
    const firstProject = runner.workspace;
    runner.titlesSupported = true;
    clearSelection();
    runner.project = "/fixture/workspace-b";
    runner.epoch++;
    await reset(6);
    runner.hold = false;
    runner.release!();
    await api.refreshSessions();
    await wait(
      "new_project_isolated",
      () => rows().length === 5 && !api.sessionPage.busy,
    );
    expect(
      api.sessions.every((row) => row.workspace === runner.workspace) &&
        api.sessionTitlesSupported === true,
      "late_cross_project_page",
    );
    await api.restore({ cold: true });
    await wait(
      "second_project_selection",
      () => rows()[0]?.getAttribute("aria-current") === "page",
    );
    api.invalidate();
    api.setSessions([]);
    clearSelection();
    runner.project = firstProject;
    runner.count = 145;
    runner.epoch++;
    root.render(createElement(Form));
    await wait("previous_selection_cleared", () => rows().length === 0);
    const start = runner.requests.length;
    await api.restore({ cold: true });
    await wait(
      "off_page_selected",
      () =>
        rows().length === 5 &&
        earlier()?.textContent === t("deskHiddenCurrent") &&
        !host.querySelector(".thread-item[aria-current]"),
    );
    const [page, restored, transcript] = runner.requests.slice(start);
    expect(
      runner.requests.length === start + 3 &&
        page?.type === "session.list" &&
        page.page?.limit === 5 &&
        !page.page.before &&
        restored?.type === "session.open" &&
        restored.sessionId === "local-000" &&
        restored.historySource === "corax" &&
        transcript?.type === "session.transcript" &&
        transcript.sessionId === "local-000" &&
        api.sessions.length === 6 &&
        api.sessions.every((row) => row.workspace === firstProject),
      "off_page_unbounded_requests",
    );
    button("showMoreSessions")!.click();
    await wait(
      "off_page_next",
      () =>
        rows().length === 26 &&
        !api.sessionPage.busy &&
        !earlier() &&
        rows()[25].getAttribute("aria-current") === "page",
    );
    for (let i = 0; i < 6; i++) {
      const old = rows().length;
      await api.loadMoreSessions();
      await wait(
        "off_page_progress",
        () => rows().length > old && !api.sessionPage.busy,
      );
    }
    expect(
      !api.sessionPage.more &&
        rows().length === 145 &&
        new Set(api.sessions.map((row) => row.id)).size === 145 &&
        rows()[144].getAttribute("aria-current") === "page",
      "off_page_duplicate_or_missing",
    );
    const openRenameMenu = async (index: number, keyboard = false) => {
      const row = rows()[index]!;
      if (keyboard) {
        row.focus();
        row.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "F10",
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        // Browsers emit a native contextmenu event after the keyboard trigger.
        const bounds = row.getBoundingClientRect();
        row.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            button: 0,
            clientX: bounds.left + 8,
            clientY: bounds.top + 8,
          }),
        );
      } else {
        const bounds = row.getBoundingClientRect();
        row.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            button: 2,
            clientX: bounds.left + 8,
            clientY: bounds.top + 8,
          }),
        );
      }
      await wait("session_context_menu", () =>
        document.querySelector(".session-context-menu"),
      );
      document
        .querySelector<HTMLButtonElement>(".session-context-item")!
        .click();
      await wait("session_rename_dialog", () =>
        document.querySelector(".session-rename-dialog"),
      );
      return document.querySelector<HTMLInputElement>(".session-rename-input")!;
    };
    const originalTitle = labels()[0]!;
    let titleInput = await openRenameMenu(0);
    expect(titleInput.value === originalTitle, "rename_prefill_current_title");
    const setInput = (input: HTMLInputElement, value: string) => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    };
    setInput(titleInput, "   ");
    document.querySelector<HTMLButtonElement>(".session-rename-save")!.click();
    await wait("rename_blank_rejected", () =>
      document.querySelector(".session-rename-error"),
    );
    document
      .querySelector<HTMLButtonElement>(".session-rename-cancel")!
      .click();
    await wait(
      "rename_cancelled",
      () => !document.querySelector(".session-rename-dialog"),
    );
    await wait(
      "cancelled_context_menu_closed",
      () => !document.querySelector(".session-context-menu"),
    );
    expect(labels()[0] === originalTitle, "rename_cancel_changed_title");
    titleInput = await openRenameMenu(0);
    const renamedTitle = "分析项目可用性差距";
    setInput(titleInput, renamedTitle);
    document.querySelector<HTMLButtonElement>(".session-rename-save")!.click();
    await wait(
      "rename_saved",
      () =>
        api.sessions[0]?.title === renamedTitle && labels()[0] === renamedTitle,
    );
    expect(
      runner.requests.some(
        (request) =>
          request.type === "session.rename" &&
          request.sessionId === api.sessions[0]?.id &&
          request.title === renamedTitle,
      ),
      "rename_command_missing",
    );
    await api.refreshSessions();
    await wait("rename_persisted", () => labels()[0] === renamedTitle);
    await wait(
      "saved_context_menu_closed",
      () => !document.querySelector(".session-context-menu"),
    );
    titleInput = await openRenameMenu(0, true);
    expect(
      titleInput.value === renamedTitle,
      "keyboard_rename_prefill_current_title",
    );
    document
      .querySelector<HTMLButtonElement>(".session-rename-cancel")!
      .click();
    await wait(
      "keyboard_rename_cancelled",
      () => !document.querySelector(".session-rename-dialog"),
    );
    await wait(
      "previous_context_menu_closed",
      () => !document.querySelector(".session-context-menu"),
    );
    const selectedBeforeActions = opened;
    const actionTrigger = host.querySelectorAll<HTMLButtonElement>(
      ".thread-actions-trigger",
    )[1];
    if (!actionTrigger) throw new Error("missing_session_actions_trigger");
    actionTrigger.focus();
    expect(
      document.activeElement === actionTrigger,
      "session_action_trigger_not_focusable",
    );
    expect(
      actionTrigger.getAttribute("aria-label") === t("renameConversation"),
      "session_action_missing_accessible_focus_state",
    );
    const fixtureWidth = host.style.width;
    host.style.width = "220px";
    const actionRow = actionTrigger.closest<HTMLElement>(".thread-row");
    const actionRowButton =
      actionRow?.querySelector<HTMLElement>(".thread-item");
    const actionTitle = actionRowButton?.querySelector<HTMLElement>("strong");
    const actionStatus =
      actionRowButton?.querySelector<HTMLElement>(".thread-status");
    const actionBounds = actionTrigger.getBoundingClientRect();
    const rowBounds = actionRow?.getBoundingClientRect();
    expect(
      !!rowBounds &&
        !!actionTitle &&
        !!actionStatus &&
        actionTitle.getBoundingClientRect().width > 0 &&
        actionBounds.right <= rowBounds.right + 1 &&
        actionTitle.getBoundingClientRect().right <= actionBounds.left + 1 &&
        actionStatus.getBoundingClientRect().width > 0,
      "narrow_sidebar_row_overlaps_or_hides_status",
    );
    host.style.width = fixtureWidth;
    actionTrigger.click();
    await wait("touch_session_rename_dialog", () =>
      document.querySelector(".session-rename-dialog"),
    );
    expect(opened === selectedBeforeActions, "session_actions_selected_row");
    document
      .querySelector<HTMLButtonElement>(".session-rename-cancel")!
      .click();
    await wait(
      "button_rename_cancelled",
      () => !document.querySelector(".session-rename-dialog"),
    );
    const selectedIndex = Array.from(rows()).findIndex((row) =>
      row.hasAttribute("aria-current"),
    );
    expect(
      selectedIndex >= 0 && rows()[selectedIndex]!.disabled,
      "missing_selected_session",
    );
    titleInput = await openRenameMenu(selectedIndex);
    expect(
      titleInput.value === labels()[selectedIndex],
      "selected_session_rename_prefill",
    );
    document
      .querySelector<HTMLButtonElement>(".session-rename-cancel")!
      .click();
    await wait(
      "selected_rename_cancelled",
      () => !document.querySelector(".session-rename-dialog"),
    );
    runner.titlesSupported = false;
    await api.refreshSessions();
    await wait(
      "legacy_titles_not_detected",
      () => api.sessionTitlesSupported === false,
    );
    expect(api.sessionTitlesSupported === false, "legacy_titles_not_detected");
    rows()[0]!.dispatchEvent(
      new MouseEvent("contextmenu", {
        bubbles: true,
        cancelable: true,
        button: 2,
      }),
    );
    expect(
      !document.querySelector(".session-context-menu"),
      "legacy_runner_rename_menu_enabled",
    );
    runner.titlesSupported = true;
    await api.refreshSessions();
    await wait(
      "new_titles_supported",
      () => api.sessionTitlesSupported === true,
    );
    expect(!failure, "history_restore_failed");
  } finally {
    runner.releaseLookup?.();
    runner.release?.();
    root.unmount();
    host.remove();
  }
}
