import { createElement, Fragment, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  remoteRef,
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
  type CoraxEvent,
  type SessionSummary,
} from "@corax/protocol";
import { useRunnerConversation } from "../src/app/use-conversation.js";
import { MainAgent } from "../src/features/workbench/MainAgent.js";
import { translate } from "../src/i18n/index.js";
import { handoffForm } from "./handoff-options-window.js";
import { LocalClient, reply } from "./local-compact-window.js";
import { connectionPanels, modelPicker } from "./connection-label-window.js";
import { HistoryClient } from "./local-history-client.js";
import { verifyNativeReturn } from "./native-return-window.js";

const connections = [
  "11111111-1111-1111-1111-111111111111",
  "22222222-2222-2222-2222-222222222222",
];
const [a, b] = connections.map((id) => remoteRef(id, "same"));
const sessionId = "local-000";
const threadId = `thread-${sessionId}`;
const digest = "c".repeat(64);

export class FollowClient extends LocalClient {
  history = new HistoryClient();
  previews: CoraxCommand[] = [];
  status: SessionSummary["status"] = "idle";
  reject?: "preview" | "start";
  private notify!: Parameters<LocalClient["onEvent"]>[0];
  private seq = 0;
  constructor(private readonly names: string[]) {
    super();
    this.history.project = this.workspace;
    this.history.count = 6;
  }
  override onEvent(listener: Parameters<LocalClient["onEvent"]>[0]) {
    this.notify = listener;
  }
  emit(type: CoraxEvent["type"], historical = false) {
    const seq = ++this.seq;
    const sent = this.sends.at(-1);
    this.notify(
      {
        version: 1,
        type,
        sessionId,
        threadId,
        seq,
        eventId: `e${seq}`,
        turnId: historical ? "previous" : "next",
        occurredAt: new Date().toISOString(),
        payload:
          sent?.main === "codex"
            ? type === "turn.failed"
              ? { code: "command_failed" }
              : {
                  source: "native",
                  main: "codex",
                  messageId: sent.messageId,
                  nativeSelection: sent.selection,
                }
            : { source: "api", main: a },
      },
      historical,
      false,
    );
  }
  override async restoreSession(id: string) {
    if (id === sessionId) {
      this.emit("turn.started", true);
      this.emit("turn.completed", true);
    }
  }
  override async command(
    cmd: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    switch (cmd.type) {
      case "models.list":
        return {
          ...reply,
          models: [
            {
              id: "compact-fixture",
              name: "same",
              isDefault: true,
              efforts: [],
            },
            ...["first", "second"].map((id) => ({
              id,
              name: "Twin",
              isDefault: false,
              efforts: ["low", "high"] as ("low" | "high")[],
              defaultEffort: "high" as const,
            })),
          ],
        };
      case "provider.manage":
        return {
          ...reply,
          providers: {
            providers: connections.map((id, i) => ({
              id,
              name: this.names[i],
              models: ["same"],
              modelAgents: {
                same: {
                  agentId: "codex",
                  source: "user",
                  status: "confirmed",
                },
              },
              baseUrl: "https://example.invalid",
            })),
            main: b,
            plan: a,
            exec: b,
            pending: false,
          },
        };
      case "session.open":
        if (cmd.historySource !== "corax") throw new Error("follow_external");
        return this.history.command(cmd);
      case "session.transcript":
        if (
          !/^local-\d{3}$/.test(cmd.sessionId) ||
          cmd.threadId !== `thread-${cmd.sessionId}`
        )
          throw new Error("follow_transcript_scope");
        return this.history.command(cmd);
      case "session.list": {
        this.history.promoteTarget = this.status !== "idle";
        const page = await this.history.command(cmd);
        if (this.status === "idle") return page;
        if (cmd.page?.limit !== 5 || cmd.page.before)
          throw new Error("follow_cursor");
        return {
          ...page,
          sessions: page.sessions!.map((row) =>
            row.id === sessionId ? { ...row, status: this.status } : row,
          ),
        };
      }
      case "session.status":
        return {
          ...reply,
          sessionId: cmd.sessionId,
          threadId: `thread-${cmd.sessionId}`,
          nativeSelection: { id: "retired" },
        };
      case "agent.handoff":
        this.previews.push(cmd);
        if (this.reject === "preview")
          return {
            ...reply,
            sessionId,
            ok: false,
            error: { code: "binding_changed", message: "fixture" },
          };
        return {
          ...reply,
          sessionId,
          handoff: {
            target: cmd.target,
            throughSeq: this.status === "failed" ? 0 : 2,
            summary: this.status === "failed" ? "" : "public excerpt",
            digest,
            truncated: false,
          },
        };
      case "turn.send":
        this.sends.push(cmd);
        if (this.reject === "start")
          return {
            ...reply,
            sessionId,
            ok: false,
            error: { code: "model_not_available", message: "fixture" },
          };
        this.status = "starting";
        this.emit("turn.starting");
        return { ...reply, sessionId, threadId, turnId: "next" };
      default:
        return super.command(cmd);
    }
  }
}

export async function verifyFollowModel(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
  committed: () => void,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("follow_scope");
  await follow(wait, committed, ["Codex", "Beta"]);
  await follow(wait, committed, ["Team A", "Team  A"]);
  for (const language of ["zh-CN", "en-US"] as const)
    await follow(wait, committed, ["Team A", "Team B"], language);
}

async function follow(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
  committed: () => void,
  names: string[],
  nativeLanguage?: "zh-CN" | "en-US",
) {
  const runner = new FollowClient(names);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  let api!: ReturnType<typeof useRunnerConversation>;
  function Form() {
    const value = useRunnerConversation(runner);
    useLayoutEffect(() => {
      api = value;
      committed();
    });
    return createElement(
      Fragment,
      null,
      createElement(MainAgent, {
        model: value.mainAgent,
        providers: value.providers,
        t: (key) => translate(nativeLanguage ?? "zh-CN", key),
        disabled: value.isBusy,
      }),
      handoffForm(value, nativeLanguage),
      connectionPanels(value),
    );
  }
  const one = (selector: string) =>
    host.querySelector<HTMLButtonElement>(selector);
  const { pick, original } = modelPicker(host, wait, names, a, b);
  const lists = () =>
    runner.history.requests.filter((c) => c.type === "session.list").length;
  const draft = "continue with the original connection";
  try {
    root.render(createElement(Form));
    try {
      await wait(
        "follow_ready",
        () => api?.runnerState === "ready" && api.sessions.length === 5,
      );
    } catch (error) {
      const calls = runner.history.requests
        .map((request) => {
          if (request.type === "session.list")
            return `L${request.includeTitles ? "t" : "p"}${request.page?.limit ?? "?"}`;
          if (request.type === "session.open") return "O";
          if (request.type === "session.status") return "S";
          return "?";
        })
        .join("");
      throw new Error(
        `${error instanceof Error ? error.message : "follow_ready_failed"}` +
          `_state_${api?.runnerState ?? "unmounted"}` +
          `_fail_${api?.failure ?? "none"}` +
          `_count_${api?.sessions.length ?? -1}` +
          `_calls_${calls || "none"}`,
        { cause: error },
      );
    }
    await api.loadMoreSessions();
    await wait("follow_more", () => api.sessions[5]?.id === sessionId);
    const number = api.sessions[5].number;
    await api.openSession(sessionId);
    await wait(
      "follow_replay",
      () => api.conversation.main === a && api.threadModel?.id === "retired",
    );
    if (nativeLanguage)
      return await verifyNativeReturn({
        runner,
        wait,
        host,
        pick,
        api: () => api,
        language: nativeLanguage,
        original: a,
        sessionId,
        digest,
      });
    api.setDraft(draft);
    await wait("follow_draft", () => api.draft === draft);
    for (const override of [b, "compact-fixture"]) {
      await pick(override);
      if (api.mainAgent.selected !== (override === b ? b : "codex"))
        throw new Error("follow_override");
      await pick();
      if (
        api.mainAgent.selected !== a ||
        api.modelSelection ||
        api.draft !== draft
      )
        throw new Error("follow_wrong_model");
    }
    if (lists() !== 2 || runner.sends.length || runner.previews.length)
      throw new Error("follow_side_effect");
    one(".send-button:enabled")!.click();
    await wait("follow_review", () => api.mainAgent.review);
    const preview = runner.previews[0];
    if (
      preview?.type !== "agent.handoff" ||
      preview.target !== a ||
      preview.historySource !== "corax" ||
      preview.sessionId !== sessionId ||
      api.mainAgent.review!.preview.summary !== "public excerpt"
    )
      throw new Error("follow_preview");
    const confirmation = () =>
      document.querySelector("dialog.workbench-dialog[open]");
    await wait("follow_confirm", () =>
      confirmation()?.querySelector("strong")?.innerText.includes(original()),
    );
    const send = [...confirmation()!.querySelectorAll("button")].find(
      (button) => button.textContent === translate("zh-CN", "handoffSend"),
    );
    if (!send) throw new Error("follow_missing_confirm");
    send.click();
    await wait("follow_starting", () => api.sessions[0]?.status === "starting");
    runner.status = "running";
    runner.emit("turn.started");
    await wait("follow_running", () => api.sessions[0]?.status === "running");
    runner.emit("message.delta");
    runner.status = "interrupt_requested";
    runner.emit("turn.interrupt_requested");
    await wait(
      "follow_stopping",
      () => api.sessions[0]?.status === "interrupt_requested",
    );
    const [sent] = runner.sends;
    if (
      runner.sends.length !== 1 ||
      runner.previews.length !== 1 ||
      runner.unexpected.length ||
      sent.main !== a ||
      sent.text !== draft ||
      sent.sessionId !== sessionId ||
      sent.selection ||
      sent.handoff !== digest ||
      sent.historySource !== "corax" ||
      lists() !== 5 ||
      api.sessions[0].number !== number ||
      api.sessions[0].id !== sessionId ||
      api.sessionPage.more ||
      api.sessions.length !== 6 ||
      new Set(api.sessions.map((s) => s.id)).size !== 6
    )
      throw new Error("follow_dispatch");
  } finally {
    root.unmount();
    host.remove();
  }
}
