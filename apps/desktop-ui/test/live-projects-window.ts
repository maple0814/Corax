import { PreferencesContext } from "../src/features/preferences/runtime.js";
import { defaultPreferences } from "../src/features/preferences/model.js";
import { createElement as h, useLayoutEffect, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import {
  ProjectHost,
  type ProjectNavigation,
  type ProjectPort,
} from "../src/app/ProjectHost.js";
import type { useRunnerConversation } from "../src/app/use-conversation.js";
import { connectionInfo, workspaceInfo } from "../src/app/workbench.js";
import { InboxFocus } from "../src/features/inbox/InboxFocus.js";
import { Sidebar } from "../src/components/Sidebar.js";
import { ConversationView } from "../src/components/ConversationView.js";
import { translate, type TranslationKey } from "../src/i18n/index.js";
import { StopRunner, reply } from "./run-stop-runner.js";
import { retryFixture } from "./workflow-retry-fixture.js";
import type { CoraxCommand, CoraxCommandResultEnvelope } from "@corax/protocol";

// The two projects deliberately reuse the same session, turn, item and message IDs.
class LiveRunner extends StopRunner {
  constructor(private path: string) {
    super();
  }
  override get workspace() {
    return this.path;
  }
  override get instanceId() {
    return this.path.slice(-1);
  }
  override async restoreSession() {}
  override async command(
    cmd: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    if (cmd.type === "plan.review" || cmd.type === "turn.send") {
      this.sent.push(cmd);
      return new Promise((resolve) => {
        this.settle = resolve;
      });
    }
    if (cmd.type === "session.list" && cmd.shelf) {
      const result = await super.command(cmd);
      const marks = {
        revision: 1,
        favorite: true,
        pinned: false,
        archived: false,
      };
      return {
        ...result,
        sessions:
          cmd.shelf === "archived"
            ? []
            : result.sessions!.map((s) => ({
                ...s,
                title: `favorite ${this.instanceId}`,
                marks,
              })),
        ...(cmd.shelf === "recent" ? { pinnedSessions: [] } : {}),
      };
    }
    return super.command(cmd);
  }
  begin(text: string) {
    this.post("message.created", { messageId: "question", text });
    this.post(
      "turn.started",
      {
        messageId: "question",
        main: "codex",
        nativeThread: "native",
        source: "native",
      },
      { turnId: "turn" },
    );
    this.post(
      "message.delta",
      { delta: this.instanceId + " start" },
      { turnId: "turn", itemId: "reply" },
    );
  }
}
type Api = ReturnType<typeof useRunnerConversation>;
type Wait = (key: string, predicate: () => unknown) => Promise<void>;
export async function verifyLiveProjects(wait: Wait) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw Error("live_scope");
  const a = new LiveRunner("/fixture/A"),
    b = new LiveRunner("/fixture/B");
  const slot = { key: "dev-" + "b".repeat(32), path: b.workspace };
  let choice: unknown = slot;
  const closed: string[] = [];
  let adds = 0;
  const notices: { category: string; click: () => void; closed: boolean }[] =
    [];
  const port: ProjectPort = {
    notices: {
      show(category, _language, click) {
        const n = { category, click, closed: false };
        notices.push(n);
        return () => {
          n.closed = true;
        };
      },
    },
    list: async () => [],
    add: async () => {
      adds++;
      if (typeof choice === "string") throw choice;
      return choice;
    },
    close: async (key) => {
      closed.push(key);
    },
    client: (project) => (project ? b : a),
  };
  const host = document.createElement("div");
  host.className = "work-column";
  document.body.prepend(host);
  const root = createRoot(host);
  const one = (s: string) => host.querySelector<HTMLButtonElement>(s);
  const click = (s: string) => {
    const el = one(s);
    if (!el || el.disabled) throw Error("live_missing_action");
    flushSync(() => el.click());
  };
  const field = () =>
    host.querySelector<HTMLTextAreaElement>(".composer-surface textarea")!;
  const t = (key: TranslationKey) => translate("zh-CN", key);
  const unexpected = () => {
    throw Error("live_unexpected");
  };
  let api!: Api, nav!: ProjectNavigation;
  function View({
    current,
    projects,
  }: {
    current: Api;
    projects: ProjectNavigation;
  }) {
    useLayoutEffect(() => {
      api = current;
      nav = projects;
    });
    const { conversation, workspace, runnerState, isBusy: busy } = current;
    const shared = {
      t,
      language: "zh-CN" as const,
      conversation,
      busy,
      workspace: workspace ? workspaceInfo(workspace) : undefined,
    };
    return h(
      Fragment,
      null,
      projects.inboxTarget &&
        h(InboxFocus, {
          c: conversation,
          target: projects.inboxTarget,
          projects,
          ready: runnerState === "ready",
          t,
        }),
      h(Sidebar, {
        ...shared,
        projects,
        width: 260,
        setWidth: unexpected,
        open: true,
        compact: false,
        connection: connectionInfo(runnerState, conversation),
        sessions: current.sessions,
        onToggle: unexpected,
        onNew: unexpected,
        onSelectSession: unexpected,
        onSettings: unexpected,
        onProjectSettings: unexpected,
        onSelectWorkspace: unexpected,
        onAddProject: () => void projects.add(),
      }),
      h(ConversationView, {
        ...shared,
        main: "codex",
        draft: current.draft,
        searchQuery: "",
        searchOpen: false,
        runnerReady: runnerState === "ready",
        replaying: current.replaying,
        canStop: current.canStop,
        models: [],
        promptsOpen: false,
        promptDisabled: true,
        setDraft: current.setDraft,
        sendTurn: current.sendTurn,
        stopTurn: current.stopTurn,
        respondToApproval: current.respondToApproval,
        respondToUserInput: current.respondToUserInput,
        reviewPlan: current.reviewPlan,
        retryTurn: current.retryTurn,
        setModelSelection: current.setModelSelection,
        onWorkspace: unexpected,
        onPrompts: unexpected,
        onContext: unexpected,
        onClearSearch: unexpected,
        onSearchChange: unexpected,
      }),
    );
  }
  const ready = (r: LiveRunner) =>
    api?.workspace === r.workspace &&
    api.conversation.sessionId === "s" &&
    api.runnerState === "ready" &&
    !nav.pending;
  try {
    root.render(
      h(
        PreferencesContext,
        {
          value: {
            ...defaultPreferences,
            general: {
              ...defaultPreferences.general,
              notices: { ...defaultPreferences.general.notices, enabled: true },
            },
          },
        },
        h(ProjectHost, {
          port,
          render: (current, projects) => h(View, { current, projects }),
        }),
      ),
    );
    await wait("live_a", () => ready(a));
    flushSync(() => {
      api.setDraft("draft A");
      a.begin("request A");
    });
    await wait(
      "live_busy",
      () =>
        api.isBusy &&
        one(".project-add:enabled") &&
        one(".workspace-picker-button:disabled"),
    );
    choice = "workspace_selection_cancelled";
    click(".project-add");
    await wait("live_cancel", () => ready(a) && !nav.failure && adds === 1);
    choice = "project_limit";
    click(".project-add");
    await wait("live_limit", () => ready(a) && nav.failure === "projectLimit");
    choice = slot;
    click(".project-add");
    await wait(
      "live_b",
      () =>
        ready(b) &&
        one(".project-inactive .thread-status") &&
        nav.rows.length === 2,
    );
    if (api.draft || api.conversation.messages.length || a.generation !== 1)
      throw Error("live_first_leak");
    flushSync(() => {
      api.setDraft("draft B");
      b.begin("request B");
      a.post(
        "message.delta",
        { delta: " done" },
        { turnId: "turn", itemId: "reply" },
      );
      a.post("turn.completed", { status: "completed" }, { turnId: "turn" });
    });
    await wait(
      "live_background",
      () =>
        api.isBusy &&
        !one(".project-inactive .thread-status") &&
        one(".message-assistant .message-body")?.textContent === "B start",
    );
    click('[data-shelf="favorites"]');
    await wait(
      "live_favorites",
      () =>
        host.querySelectorAll(".library-item").length === 2 &&
        one('.library-item button[title="favorite A"]:enabled') &&
        one('.library-item button[title="favorite B"]:disabled'),
    );
    click('.library-item button[title="favorite A"]');
    await wait(
      "live_back",
      () =>
        ready(a) &&
        api.draft === "draft A" &&
        one(".message-assistant .message-body")?.textContent ===
          "A start done" &&
        one(".project-inactive .thread-status"),
    );
    if (
      !one(".project-gear:disabled") ||
      a.generation !== 1 ||
      b.generation !== 1
    )
      throw Error("live_restart");
    const ids = { turnId: "turn", itemId: "question-item" };
    flushSync(() =>
      b.post(
        "user_input.requested",
        {
          inputId: "choice",
          status: "pending",
          questions: [
            {
              id: "q",
              question: "Choose A or B",
              header: "Choose",
              isOther: true,
              options: [
                { label: "A", description: "one" },
                { label: "B", description: "two" },
              ],
            },
          ],
        },
        ids,
      ),
    );
    await wait("inbox_badge", () => one(".inbox-count")?.textContent === "1");
    const requests = notices.filter((n) => n.category === "input");
    if (requests.length !== 1 || requests[0].closed)
      throw Error("notice_background");
    flushSync(() => requests[0].click());
    await wait(
      "notice_target",
      () =>
        ready(b) &&
        requests[0].closed &&
        one('.user-input-card[data-input-id="choice"]') ===
          document.activeElement,
    );
    if (api.draft !== "draft B" || b.sent.length || a.sent.length)
      throw Error("notice_dispatch");
    click(".project-inactive");
    await wait("notice_return", () => ready(a) && api.draft === "draft A");
    flushSync(() => requests[0].click());
    if (!ready(a) || notices.filter((n) => n.category === "input").length !== 1)
      throw Error("notice_replayed");
    click(".inbox-toggle");
    await wait("inbox_action", () =>
      one('.inbox-entry[data-kind="input"]:enabled')?.textContent?.includes(
        "favorite B",
      ),
    );
    click('.inbox-entry[data-kind="input"]');
    await wait(
      "inbox_focus",
      () =>
        ready(b) &&
        api.isBusy &&
        one('.user-input-card[data-input-id="choice"]') ===
          document.activeElement,
    );
    if (api.draft !== "draft B" || b.sent.length || a.sent.length)
      throw Error("inbox_dispatched");
    flushSync(() =>
      b.post(
        "user_input.resolved",
        { inputId: "choice", status: "expired" },
        ids,
      ),
    );
    await wait("inbox_removed", () => !one(".inbox-count"));
    click(".project-inactive");
    await wait("inbox_back", () => ready(a) && api.draft === "draft A");
    choice = { ...slot, path: "/fixture/C" };
    click(".project-add");
    await wait(
      "live_conflict",
      () => ready(a) && nav.failure === "workspaceSelectionFailed",
    );
    choice = slot;
    click(".project-add");
    await wait(
      "live_reuse",
      () => ready(b) && api.draft === "draft B" && nav.rows.length === 2,
    );
    flushSync(() =>
      b.post(
        "turn.failed",
        { code: "codex_process_exited" },
        { turnId: "turn" },
      ),
    );
    await wait(
      "live_failed",
      () =>
        one(".answer-request summary") &&
        one(".answer-recovery > button:disabled"),
    );
    click(".answer-request summary");
    if (
      one(".answer-request pre")?.textContent !== "request B" ||
      field().value !== "draft B" ||
      b.sent.length ||
      b.generation !== 1
    )
      throw Error("live_recovery_scope");
    click(".project-inactive");
    await wait("live_dirty", () => ready(a) && one(".project-gear:disabled"));
    click(".project-inactive");
    await wait("live_clear", () => ready(b));
    const { verifyGlobalSearch } = await import("./global-search-window.js");
    await verifyGlobalSearch(wait, nav);
    if (api.draft !== "draft B" || !ready(b))
      throw Error("global_changed_draft");
    flushSync(() => api.setDraft(""));
    click(".project-inactive");
    await wait(
      "live_idle",
      () => ready(a) && one(".project-inactive + .project-gear:enabled"),
    );
    click(".project-inactive + .project-gear");
    await wait(
      "live_close",
      () => ready(a) && nav.rows.length === 1 && b.generation === 2,
    );
    if (
      closed.join() !== slot.key ||
      a.generation !== 1 ||
      a.sent.length ||
      b.sent.length ||
      a.unexpected ||
      b.unexpected
    )
      throw Error("live_extra_dispatch");
    flushSync(() => api.setDraft(""));
    await verifyReview(a, wait, () => api, field, host);
    await verifyRetry(a, wait, host, () => api);
  } finally {
    root.unmount();
    host.remove();
  }
}

async function verifyReview(
  runner: LiveRunner,
  wait: Wait,
  read: () => Api,
  field: () => HTMLTextAreaElement,
  host: HTMLElement,
) {
  const template = retryFixture(0).plans![0];
  const request = "/corax orchestrate verify callback";
  const button = (name: string) =>
    [
      ...host.querySelectorAll<HTMLButtonElement>(
        ".plan-sheet footer button:enabled",
      ),
    ].find((el) => el.textContent === name);
  for (const [i, decision] of (
    ["revision_requested", "revision_requested", "rejected"] as const
  ).entries()) {
    const revision = {
      ...template.revision,
      revisionId: "revision-" + i,
      hash: String(i + 1).repeat(64),
    };
    const text = request + i;
    flushSync(() => {
      read().setDraft("");
      runner.post("message.created", { messageId: "q" + i, text });
      runner.post("plan.revised", { revision });
    });
    const label = decision === "rejected" ? "拒绝" : "要求修改";
    await wait("review_locked", () => field()?.readOnly && button(label));
    field().dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    field().form?.requestSubmit();
    await read().sendTurn("blocked");
    if (runner.sent.length !== i) throw Error("review_lock_bypass");
    flushSync(() => button(label)!.click());
    const cmd = runner.sent.at(-1);
    if (
      cmd?.type !== "plan.review" ||
      cmd.hash !== revision.hash ||
      cmd.decision !== decision ||
      cmd.revisionId !== revision.revisionId
    )
      throw Error("review_wrong_revision");
    flushSync(() =>
      runner.post("plan.reviewed", {
        revision,
        review: {
          ...template.review!,
          decision,
          revisionId: revision.revisionId,
          hash: revision.hash,
        },
      }),
    );
    await wait("review_unlocked", () => !field().readOnly);
    if (i === 1) flushSync(() => read().setDraft("new draft"));
    runner.settle!({ ...reply, sessionId: "s" });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await wait(
      "review_draft",
      () => field().value === (i === 0 ? text : i === 1 ? "new draft" : ""),
    );
    if (runner.sent.length !== i + 1 || runner.unexpected)
      throw Error("review_dispatched");
  }
}

async function verifyRetry(
  runner: LiveRunner,
  wait: Wait,
  host: HTMLElement,
  read: () => Api,
) {
  const main = "remote:10000000-0000-4000-8000-000000000000:fixture";
  const text = "check only";
  const retry = () =>
    host.querySelector<HTMLButtonElement>(".answer-recovery > button:enabled");
  const sendCount = () =>
    runner.sent.filter((cmd) => cmd.type === "turn.send").length;
  for (const id of ["mismatch", "valid"]) {
    const ids = { turnId: id };
    flushSync(() => {
      read().setDraft("keep this draft");
      runner.post("message.created", { text, messageId: id }, ids);
      runner.post(
        "turn.started",
        { main, messageId: id, status: "running", source: "api" },
        ids,
      );
      if (id === "valid")
        runner.post(
          "message.delta",
          { delta: "partial" },
          { ...ids, itemId: "answer" },
        );
      runner.post(
        "turn.failed",
        {
          main,
          code: "provider_network",
          retryMessageId: id === "valid" ? id : "question",
        },
        ids,
      );
    });
    if (id === "mismatch") {
      await read().retryTurn(id);
      if (retry() || sendCount()) throw Error("retry_wrong_binding");
    }
  }
  await wait("retry_enabled", () => retry());
  const count = () => host.querySelectorAll(".message-user").length;
  const users = count();
  const button = retry()!;
  flushSync(() => {
    button.click();
    button.click();
  });
  const cmd = runner.sent.at(-1);
  if (
    sendCount() !== 1 ||
    cmd?.type !== "turn.send" ||
    cmd.retryOf !== "valid" ||
    cmd.main !== main ||
    cmd.text !== text ||
    !cmd.messageId ||
    cmd.messageId === "valid" ||
    cmd.sessionId !== "s"
  )
    throw Error("retry_dispatch");
  const ids = { turnId: "new-attempt" };
  flushSync(() => {
    runner.post("message.created", { messageId: cmd.messageId, text }, ids);
    runner.post(
      "turn.started",
      {
        main,
        retryOf: cmd.retryOf,
        messageId: cmd.messageId,
        status: "running",
        source: "api",
      },
      ids,
    );
    runner.post(
      "message.delta",
      { delta: "resolved" },
      { ...ids, itemId: "answer" },
    );
    runner.post("turn.completed", { main, status: "completed" }, ids);
  });
  runner.settle!({ ...reply, sessionId: "s", ...ids });
  await wait(
    "retry_finished",
    () =>
      read().conversation.turnStatus === "completed" &&
      host.querySelector(".message-column")?.textContent?.includes("resolved"),
  );
  if (
    count() !== users ||
    retry() ||
    read().draft !== "keep this draft" ||
    !host.querySelector(".message-column")?.textContent?.includes("partial") ||
    sendCount() !== 1
  )
    throw Error("retry_history");
}
