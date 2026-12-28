import { createElement, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  defaultPolicy,
  remoteRef,
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
} from "@corax/protocol";
import { verifyMainDefault } from "./main-default-window.js";
import { handoffForm, verifyHandoffOptions } from "./handoff-options-window.js";
import { useRunnerConversation } from "../src/app/use-conversation.js";
import { CoraxRunnerClient } from "../src/runner/client.js";

const initial = { sessionId: "first", threadId: "original" };
const provider = "11111111-1111-1111-1111-111111111111";
const remote = remoteRef(provider, "text");
const selection = { id: "chosen", effort: "high" } as const;
const reply = {
  version: 1,
  kind: "result",
  requestId: "fixture",
  ok: true,
} as const;

class DraftRunner extends CoraxRunnerClient {
  private ready?: () => void;
  configured?: string;
  creates = 0;
  sends: Extract<CoraxCommand, { type: "turn.send" }>[] = [];
  previews = 0;
  delayPreview = false;
  rejectPreview = false;
  rejectSend = false;
  uncertainSend = false;
  holdSend = false;
  releaseSend?: () => void;
  release?: () => void;
  override get workspace() {
    return "draft-fixture";
  }
  override get instanceId() {
    return "draft-runner";
  }
  override onState(listener: Parameters<CoraxRunnerClient["onState"]>[0]) {
    this.ready = () => listener("ready");
  }
  override async connect() {
    this.ready?.();
  }
  override connectionGuard() {
    return () => true;
  }
  override async command(
    cmd: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    switch (cmd.type) {
      case "provider.manage":
        if (cmd.action === "main") this.configured = cmd.main;
        return {
          ...reply,
          providers: {
            ...(this.configured ? { main: this.configured } : {}),
            providers: [
              {
                id: provider,
                name: "fixture",
                baseUrl: "https://example.invalid",
                models: ["text"],
              },
            ],
            pending: false,
            exec: cmd.action === "roles" ? cmd.exec : "chosen",
            plan: "",
          },
        };
      case "models.list":
        return {
          ...reply,
          models: [
            {
              id: selection.id,
              name: "chosen",
              efforts: ["low", "high"],
              isDefault: false,
              defaultEffort: "high",
            },
            {
              id: "other",
              name: "other",
              efforts: ["low", "high"],
              isDefault: false,
              defaultEffort: "low",
            },
          ],
        };
      case "policy.set":
        return { ...reply, policy: cmd.policy };
      case "session.list":
        return { ...reply, sessions: [] };
      case "policy.get":
        return { ...reply, policy: defaultPolicy };
      case "session.create":
        this.creates++;
        return { ...reply, ...initial };
      case "session.status":
        return { ...reply, ...initial, nativeSelection: { id: "registered" } };
      case "turn.send":
        this.sends.push(cmd);
        if (this.holdSend)
          await new Promise<void>((done) => {
            this.releaseSend = done;
          });
        if (this.uncertainSend)
          return {
            ...reply,
            sessionId: cmd.sessionId,
            ok: false,
            error: { code: "turn_start_uncertain", message: "fixture" },
          };
        return this.sends.length === 1 || this.rejectSend
          ? {
              ...reply,
              ...initial,
              sessionId: cmd.sessionId,
              ok: false,
              error: { code: "model_not_available", message: "fixture" },
            }
          : { ...reply, ...initial, turnId: "accepted" };
      case "agent.handoff":
        this.previews++;
        if (this.rejectPreview)
          return {
            ...reply,
            ok: false,
            error: { code: "binding_changed", message: "fixture" },
          };
        if (this.delayPreview)
          await new Promise<void>((resolve) => {
            this.release = resolve;
          });
        return {
          ...reply,
          sessionId: cmd.sessionId,
          handoff: {
            target: cmd.target,
            throughSeq: 1,
            summary: "sample",
            truncated: false,
            digest: "b".repeat(64),
          },
        };
      default:
        return { ...reply, ok: false };
    }
  }
}

// Run the actual composer hooks with a private client. No socket or provider.
export async function verifyDraftBinding(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
  committed: () => void,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("draft_binding_scope");
  await verifyMainDefault(wait, committed);
  const runner = new DraftRunner();
  const host = document.createElement("div");
  const root = createRoot(host);
  let showComposer = false;
  let api!: ReturnType<typeof useRunnerConversation>;
  function Form() {
    const value = useRunnerConversation(runner);
    useLayoutEffect(() => {
      api = value;
      committed();
    });
    return showComposer ? handoffForm(value) : null;
  }
  const open = async (sessionId: string, threadId: string) => {
    api.dispatch({
      type: "command_result",
      commandType: "session.open",
      result: { ...reply, sessionId, threadId, readOnly: false },
    });
    await wait(
      "draft_open",
      () =>
        api.conversation.sessionId === sessionId &&
        api.conversation.threadId === threadId,
    );
  };
  const choose = async () => {
    api.mainAgent.choose(remote);
    await wait("draft_remote", () => api.mainAgent.selected === remote);
  };
  const errors: string[] = [];
  try {
    root.render(createElement(Form));
    await wait(
      "draft_ready",
      () => api?.runnerState === "ready" && api.models.length,
    );
    api.setDraft("first draft");
    api.setModelSelection(selection);
    await wait("draft_select", () => api.modelSelection && api.draft);
    await api.sendTurn(api.draft);
    await wait(
      "draft_refused",
      () =>
        api.conversation.error && api.draft === "first draft" && !api.isBusy,
    );
    if (
      api.mainAgent.returned ||
      api.modelSelection?.effort !== "high" ||
      runner.sends.length !== 1
    )
      errors.push("first");
    await api.sendTurn(api.draft);
    await wait("draft_accepted", () => api.conversation.turnId === "accepted");
    if (
      api.modelSelection ||
      api.draft ||
      runner.creates !== 1 ||
      runner.sends.length !== 2 ||
      runner.sends.some(
        (c) =>
          c.sessionId !== initial.sessionId ||
          c.selection?.id !== selection.id ||
          c.selection.effort !== "high" ||
          c.text !== "first draft",
      ) ||
      runner.sends[0].messageId === runner.sends[1].messageId
    )
      errors.push("retry");
    await open("second", "another");
    await choose();
    await open("first", "original");
    await open("second", "another");
    if (api.mainAgent.selected !== "codex") errors.push("return");
    await choose();
    await open("second", "replacement");
    if (api.mainAgent.selected !== "codex") errors.push("thread");
    for (const rebuild of [true, false]) {
      await choose();
      const previous = api.mainAgent.review;
      let settled = false;
      const decision = api.mainAgent.authorize().finally(() => {
        settled = true;
      });
      await wait(
        "draft_preview",
        () => api.mainAgent.review && api.mainAgent.review !== previous,
      );
      const stale = api.mainAgent.review!;
      const seq = rebuild ? 1 : 2;
      api.dispatch({
        type: "runner_event",
        event: {
          version: 1,
          type: "session.status",
          sessionId: "second",
          threadId: "replacement",
          seq,
          eventId: `status-${seq}`,
          occurredAt: new Date().toISOString(),
          payload: rebuild
            ? { status: "idle", reason: "history_rebuilt" }
            : { status: "closed" },
        },
      });
      await wait("draft_status", () => api.conversation.lastSequence === seq);
      const visible = !!api.mainAgent.review;
      stale.resolve(true);
      await wait("draft_resolved", () => settled && !api.mainAgent.review);
      if ((await decision) || visible || api.mainAgent.selected !== "codex")
        errors.push(rebuild ? "rebuilt" : "closed");
    }
    if (runner.previews !== 2 || runner.sends.length !== 2)
      errors.push("calls");
    await open("edited", "same-thread");
    await choose();
    const edit = async (text: string) => {
      api.setDraft(text);
      await wait("draft_edited", () => api.draft === text);
    };
    await edit("prior");
    runner.delayPreview = true;
    let settled = false;
    const late = api.sendTurn(api.draft).finally(() => {
      settled = true;
    });
    await wait("draft_loading", () => runner.release);
    await edit("updated");
    await wait("draft_retired", () => settled || api.mainAgent.review);
    runner.release!();
    runner.delayPreview = false;
    await wait("draft_stale", () => settled || api.mainAgent.review);
    if (api.mainAgent.review) {
      api.mainAgent.review.resolve(true);
      await late;
      await wait("draft_sent_old", () => runner.sends.length > 2 && !api.draft);
      throw new Error("draft_sent_old");
    }
    await late;
    if (api.draft !== "updated" || runner.sends.length !== 2)
      errors.push("edited");
    const retry = api.sendTurn(api.draft);
    await wait("draft_new_preview", () => api.mainAgent.review);
    const old = api.mainAgent.review!;
    await edit("changed");
    await edit("updated");
    old.resolve(true);
    await retry;
    if (
      api.mainAgent.review ||
      api.draft !== "updated" ||
      runner.sends.length !== 2
    )
      errors.push("stale");
    const confirmed = api.sendTurn(api.draft);
    await wait(
      "draft_fresh",
      () => api.mainAgent.review && api.mainAgent.review !== old,
    );
    api.mainAgent.review!.resolve(true);
    await confirmed;
    await wait(
      "draft_confirmed",
      () => !api.draft && runner.sends.length === 3,
    );
    const final = runner.sends[2];
    if (
      runner.previews !== 5 ||
      final.main !== remote ||
      final.sessionId !== "edited" ||
      final.text !== "updated" ||
      final.handoff !== "b".repeat(64)
    )
      errors.push("confirm");
    if (errors.length) throw new Error("draft_" + errors.join("_"));
    await open("refused", "another");
    await edit("review before sending");
    await choose();
    runner.rejectPreview = true;
    await api.sendTurn(api.draft);
    await wait(
      "handoff_preview_refused",
      () => api.mainAgent.selected === "codex" && !api.isBusy,
    );
    if (
      api.mainAgent.returned !== remote ||
      runner.sends.length !== 3 ||
      api.draft !== "review before sending"
    )
      throw new Error("handoff_preview_return");
    await edit("");
    if (api.mainAgent.returned) throw new Error("handoff_after_clear");
    await edit("review again");
    await choose();
    runner.rejectPreview = false;
    runner.rejectSend = true;
    const refused = api.sendTurn(api.draft);
    await wait("handoff_send_preview", () => api.mainAgent.review);
    api.mainAgent.review!.resolve(true);
    await refused;
    await wait(
      "handoff_send_refused",
      () =>
        api.mainAgent.selected === "codex" &&
        api.draft === "review again" &&
        !api.isBusy,
    );
    if (
      api.mainAgent.returned !== remote ||
      runner.sends.at(-1)?.main !== remote ||
      Number(runner.sends.length) !== 4
    )
      throw new Error("handoff_send_return");
    await open("other-group", "not-here");
    await open("refused", "another");
    if (
      api.mainAgent.returned ||
      api.mainAgent.selected !== "codex" ||
      String(api.draft) !== "review again"
    )
      throw new Error("handoff_return_leak");
    runner.rejectSend = false;
    runner.uncertainSend = true;
    await choose();
    const uncertain = api.sendTurn(api.draft);
    await wait("handoff_unknown_preview", () => api.mainAgent.review);
    api.mainAgent.review!.resolve(true);
    await uncertain;
    await wait(
      "handoff_unknown_status",
      () => api.conversation.turnStatus === "start_unknown",
    );
    if (
      api.mainAgent.returned ||
      !api.isBusy ||
      String(api.mainAgent.selected) !== remote ||
      Number(runner.sends.length) !== 5
    )
      throw new Error("handoff_premature_return");
    await api.sendTurn(api.draft);
    if (Number(runner.sends.length) !== 5 || Number(runner.previews) !== 8)
      throw new Error("handoff_unknown_retry");

    const finish = async (outcome = "success") => {
      const messageId = runner.sends.at(-1)!.messageId;
      const turnId = "turn-" + runner.sends.length;
      const sendEvent = (
        type:
          | "turn.started"
          | "turn.completed"
          | "turn.failed"
          | "turn.interrupted",
        seq: number,
        payload: Record<string, unknown>,
      ) =>
        api.dispatch({
          type: "runner_event",
          event: {
            version: 1,
            type,
            sessionId: api.conversation.sessionId!,
            threadId: api.conversation.threadId,
            turnId,
            seq,
            eventId: type + "-" + seq,
            occurredAt: new Date().toISOString(),
            payload,
          },
        });
      const seq = api.conversation.lastSequence + 1;
      sendEvent("turn.started", seq, {
        messageId,
        status: "running",
        source: "native",
      });
      await wait(
        "delivery_running",
        () => api.conversation.turnStatus === "running",
      );
      sendEvent(
        outcome === "failed"
          ? "turn.failed"
          : outcome === "interrupted"
            ? "turn.interrupted"
            : "turn.completed",
        seq + 1,
        outcome === "failed"
          ? { code: "command_failed" }
          : outcome === "interrupted"
            ? {}
            : { main: remote },
      );
      await wait(
        "delivery_terminal",
        () => !api.isBusy && api.conversation.lastSequence === seq + 1,
      );
    };
    await finish();
    await new Promise((resolve) => setTimeout(resolve, 40));
    if (
      api.draft ||
      api.conversation.messages.at(-1)?.delivery ||
      String(api.conversation.error) === "sendUnknown" ||
      api.mainAgent.selected !== remote
    )
      throw new Error("delivery_confirmed_stale");
    for (const outcome of ["edited", "failed", "interrupted", "early"]) {
      await open("delivery-" + outcome, "private");
      await edit("same words");
      await choose();
      if (outcome === "early") runner.holdSend = true;
      const sent = api.sendTurn(api.draft);
      await wait("delivery_preview", () => api.mainAgent.review);
      api.mainAgent.review!.resolve(true);
      if (outcome === "early") {
        await wait("delivery_delayed", () => runner.releaseSend);
        await finish();
        runner.releaseSend!();
        await sent;
      } else {
        await sent;
        await wait(
          "delivery_uncertain",
          () =>
            api.conversation.turnStatus === "start_unknown" &&
            api.draft === "same words",
        );
        if (outcome === "edited") {
          await edit("new text");
          await edit("same words");
        }
        await finish(outcome);
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
      if (
        api.draft !==
          (outcome === "early" || outcome === "interrupted"
            ? ""
            : "same words") ||
        String(api.conversation.error) === "sendUnknown" ||
        (outcome === "failed"
          ? api.mainAgent.returned !== remote ||
            api.mainAgent.selected !== "codex"
          : !!api.mainAgent.returned ||
            api.mainAgent.selected !==
              (outcome === "interrupted" ? "codex" : remote))
      )
        throw new Error("delivery_" + outcome);
    }
    if (Number(runner.sends.length) !== 9 || Number(runner.previews) !== 12)
      throw new Error("delivery_resent");
    runner.uncertainSend = false;
    runner.holdSend = false;
    runner.rejectSend = true;
    showComposer = true;
    document.body.append(host);
    await verifyHandoffOptions({ wait, host, runner, api: () => api, remote });
  } finally {
    root.unmount();
    host.remove();
  }
}
