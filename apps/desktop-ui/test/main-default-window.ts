import { createElement, Fragment, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  remoteRef,
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
} from "@corax/protocol";
import { useRunnerConversation } from "../src/app/use-conversation.js";
import { CoraxRunnerClient } from "../src/runner/client.js";
import { ProviderPanel } from "../src/features/providers/ProviderPanel.js";
import { MainAgent } from "../src/features/workbench/MainAgent.js";
import { translate } from "../src/i18n/index.js";
import {
  verifyClearedDraft,
  type PendingFirstSend,
} from "./draft-clear-window.js";
import { handoffForm } from "./handoff-options-window.js";

const id = "22222222-2222-2222-2222-222222222222";
const remote = remoteRef(id, "other");
const reply = {
  version: 1,
  kind: "result",
  ok: true,
  requestId: "fixture",
} as const;
class Client extends CoraxRunnerClient {
  controlled?: PendingFirstSend;
  private ready?: () => void;
  saved: string | undefined;
  invalid = false;
  lost = false;
  creates = 0;
  rejectCreate = false;
  releaseCreate?: () => void;
  acceptTurn = false;
  requests: Extract<CoraxCommand, { type: "turn.send" }>[] = [];
  override get workspace() {
    return "main-fixture";
  }
  override get instanceId() {
    return "main-test";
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
    if (cmd.type === "provider.manage") {
      if (cmd.action === "main") this.saved = cmd.main;
      return {
        ...reply,
        providers: {
          providers: [
            {
              id,
              name: "second",
              baseUrl: "https://example.invalid",
              models: this.invalid ? ["other2"] : ["other"],
            },
          ],
          plan: remote,
          exec: remote,
          pending: false,
          ...(this.saved && !this.lost ? { main: this.saved } : {}),
        },
      };
    }
    if (cmd.type === "models.list")
      return {
        ...reply,
        models: [
          {
            id: "native-fixture",
            name: "Native fixture",
            isDefault: true,
            efforts: ["high"],
            defaultEffort: "high",
          },
        ],
      };
    if (cmd.type === "session.list") return { ...reply, sessions: [] };
    if (cmd.type === "session.create") {
      this.creates++;
      if (this.controlled) return this.controlled.create();
      if (this.rejectCreate) {
        await new Promise<void>((resolve) => {
          this.releaseCreate = resolve;
        });
        return {
          ...reply,
          ok: false,
          error: { code: "provider_busy", message: "fixture" },
        };
      }
      return {
        ...reply,
        sessionId: this.acceptTurn ? "fresh" : "new",
        threadId: "thread",
      };
    }
    if (cmd.type === "turn.send") {
      this.requests.push(cmd);
      if (this.controlled) return this.controlled.send();
      if (this.acceptTurn)
        return {
          ...reply,
          sessionId: this.acceptTurn ? "fresh" : "new",
          threadId: "thread",
          turnId: "first",
        };
    }
    return {
      ...reply,
      ok: false,
      error: { code: "model_not_available", message: "fixture" },
    };
  }
}
export async function verifyMainDefault(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
  committed: () => void,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("default_scope");
  const runner = new Client();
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
      createElement(ProviderPanel, {
        ...value,
        t: (k) => translate("zh-CN", k),
        section: "roles",
      }),
      createElement(MainAgent, {
        t: (k) => translate("zh-CN", k),
        model: value.mainAgent,
        disabled: value.isBusy,
        providers: value.providers,
      }),
      handoffForm(value),
    );
  }
  const picker = () => host.querySelector<HTMLButtonElement>("#model-main")!;
  const current = () =>
    host.querySelector<HTMLButtonElement>(".model-picker-button")!;
  const choose = async (target: string) => {
    current().click();
    const id = target === "codex" ? "native-fixture" : target;
    const option = () =>
      host.querySelector<HTMLButtonElement>(
        `.model-picker-option[title="${id}"]`,
      );
    await wait("default_model_menu", () => option());
    option()!.click();
    await wait(
      target === "codex" ? "default_chosen_native" : "default_chosen_api",
      () =>
        !host.querySelector(".model-picker-menu") &&
        api.mainAgent.selected === target,
    );
  };
  const edit = async (text: string) => {
    api.setDraft(text);
    await wait("default_edit", () => api.draft === text);
  };
  const openOption = async (value: string) => {
    picker().click();
    const option = () =>
      [
        ...document.querySelectorAll<HTMLElement>(".ui-options .ui-option"),
      ].find((item) => item.dataset.value === value);
    await wait(
      "default_options",
      () => picker().getAttribute("aria-expanded") === "true" && option(),
    );
    return option()!;
  };
  const save = async (next: string) => {
    (await openOption(next)).click();
    await wait(
      "default_save",
      () =>
        api.providers?.main === next &&
        !api.providerBusy &&
        picker().value === next &&
        picker().getAttribute("aria-expanded") === "false",
    );
    if (api.providers?.plan !== remote || api.providers.exec !== remote)
      throw new Error("default_roles");
  };
  const expect = (target: string) => {
    if (
      api.mainAgent.selected !== target ||
      !current() ||
      (target === remote && !current().textContent?.includes("other"))
    )
      throw new Error("default_recipient");
  };
  const submit = async () => {
    let settled = false;
    const sent = api.sendTurn(api.draft).finally(() => {
      settled = true;
      committed();
    });
    await wait("default_send", () => settled || api.mainAgent.review);
    if (api.mainAgent.review) throw new Error("default_unexpected_handoff");
    await sent;
  };
  const list = async () => {
    await api.manageProvider({ type: "provider.manage", action: "list" });
    await wait("default_list", () => !api.providerBusy && !!api.providers);
  };
  try {
    root.render(createElement(Form));
    await wait(
      "default_ready",
      () => api?.runnerState === "ready" && !!api.providers,
    );
    expect("codex");
    await edit("local draft");
    await save(remote);
    expect("codex");
    await edit("");
    expect(remote);
    await edit("remote draft");
    await save("codex");
    expect(remote);
    api.dispatch({
      type: "command_result",
      commandType: "session.open",
      result: {
        ...reply,
        sessionId: "old",
        threadId: "old-thread",
        readOnly: false,
      },
    });
    await wait("default_old", () => api.conversation.sessionId === "old");
    await save(remote);
    expect("codex");
    api.dispatch({ type: "reset" });
    await wait("default_return", () => api.draft === "remote draft");
    expect("");
    const messageLabel = () =>
      host
        .querySelector(".composer-surface textarea")
        ?.getAttribute("aria-label");
    if (
      current().disabled ||
      current().querySelector(
        ".model-picker-button > span:not(.agent-mark):not(.effort-label):not(.model-speed-label)",
      )?.textContent !== "选择模型" ||
      current().title !== "选择模型" ||
      current().getAttribute("aria-label") !== "模型: 选择模型" ||
      messageLabel() !== "消息草稿，发送前请选择模型" ||
      !host.querySelector(".send-button:disabled") ||
      host.querySelector(
        ".permission-control, .effort-bars, .effort-label, .plan-trigger",
      )
    )
      throw new Error("default_unassigned_display");
    await submit();
    if (runner.creates || runner.requests.length)
      throw new Error("default_unverified_sent");
    await choose("codex");
    await wait("default_override", () => api.mainAgent.selected === "codex");
    if (
      !current().title.includes("Codex · Native fixture") ||
      messageLabel() !== "给 Codex 发消息" ||
      !host.querySelector(".permission-control") ||
      !host.querySelector(".send-button:enabled")
    )
      throw new Error("default_assigned_display");
    await save("codex");
    await save(remote);
    expect("codex");
    const follow = () =>
      host.querySelector<HTMLButtonElement>(
        ".model-picker-option:not([title])",
      );
    const restoreDefault = async (target: string) => {
      current().click();
      await wait("default_follow_menu", follow);
      if (follow()!.textContent !== "使用项目默认模型")
        throw new Error("default_restore_label");
      follow()!.click();
      await wait(
        "default_follow",
        () =>
          !api.modelSelection && api.mainAgent.selected === target && !follow(),
      );
    };
    await restoreDefault(remote);
    await save("codex");
    expect(remote);
    if (api.draft !== "remote draft") throw new Error("default_follow_draft");
    await save(remote);
    await choose("codex");
    await choose(remote);
    current().click();
    const active = () =>
      host.querySelector<HTMLButtonElement>(
        `.model-picker-option[title="${remote}"][aria-pressed="true"]`,
      );
    await wait("default_current_api", active);
    active()!.click();
    await wait(
      "default_reselected",
      () =>
        current().getAttribute("aria-expanded") === "false" &&
        !host.querySelector(".model-picker-menu"),
    );
    await wait("default_explicit", () => api.mainAgent.selected === remote);
    runner.invalid = true;
    await list();
    await wait(
      "default_missing",
      () =>
        current().textContent?.includes(remote) && picker().value === remote,
    );
    const missing = await openOption(remote);
    if (missing.getAttribute("aria-disabled") !== "true")
      throw new Error("default_missing_enabled");
    missing.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    await wait(
      "default_closed",
      () => picker().getAttribute("aria-expanded") === "false",
    );
    await submit();
    if (runner.creates || runner.requests.length)
      throw new Error("default_missing_sent");
    runner.invalid = false;
    await list();
    await wait("default_restored", () =>
      current().textContent?.includes("second · other"),
    );
    runner.lost = true;
    if (
      await api.manageProvider({
        type: "provider.manage",
        action: "main",
        main: "codex",
      })
    )
      throw new Error("default_bad_receipt");
    await wait(
      "default_unknown",
      () => !api.providers && api.providerError === "providerUnknown",
    );
    await submit();
    if (runner.creates || runner.requests.length)
      throw new Error("default_unknown_sent");
    runner.lost = false;
    await list();
    await wait("default_readback", () => api.providers?.main === "codex");
    expect(remote);
    await edit("");
    api.dispatch({
      type: "command_result",
      commandType: "session.open",
      result: {
        ...reply,
        sessionId: "old2",
        threadId: "other-thread",
        readOnly: false,
      },
    });
    await wait("default_old2", () => api.conversation.sessionId === "old2");
    await save(remote);
    api.dispatch({ type: "reset" });
    await wait(
      "default_new",
      () => !api.conversation.sessionId && api.mainAgent.selected === remote,
    );
    await edit("first");
    await choose("codex");
    await restoreDefault(remote);
    runner.rejectCreate = true;
    const creating = submit();
    await wait(
      "default_creating",
      () => runner.releaseCreate && api.isBusy && !api.draft,
    );
    await save("codex");
    expect(remote);
    runner.releaseCreate!();
    await creating;
    await wait(
      "default_create_refused",
      () => !api.isBusy && api.draft === "first",
    );
    expect(remote);
    if (runner.requests.length || api.conversation.sessionId)
      throw new Error("default_create_dispatched");
    runner.rejectCreate = false;
    await submit();
    await wait(
      "default_refused",
      () =>
        api.conversation.sessionId === "new" &&
        api.draft === "first" &&
        !api.isBusy,
    );
    const sent = runner.requests[0];
    if (
      Number(runner.creates) !== 2 ||
      Number(runner.requests.length) !== 1 ||
      sent?.main !== remote ||
      sent.selection ||
      sent.handoff ||
      sent.executor ||
      sent.text !== "first"
    )
      throw new Error("default_wrong_command");
    expect(remote);
    // A failure after the Runner accepted the first send has no previous
    // successful agent to return to. The target must survive a later default.
    api.dispatch({ type: "reset" });
    await wait(
      "default_blank_again",
      () => !api.conversation.sessionId && !api.draft,
    );
    await save(remote);
    await edit("accepted then failed");
    runner.acceptTurn = true;
    await submit();
    await wait(
      "default_running",
      () => api.conversation.turnStatus === "running",
    );
    await save("codex");
    api.dispatch({
      type: "runner_event",
      event: {
        version: 1,
        type: "turn.failed",
        sessionId: "fresh",
        threadId: "thread",
        turnId: "first",
        seq: 1,
        eventId: "failed",
        occurredAt: new Date().toISOString(),
        payload: { code: "command_failed" },
      },
    });
    await wait(
      "default_async_failure",
      () => !api.isBusy && api.draft === "accepted then failed",
    );
    expect(remote);
    if (
      api.mainAgent.returned ||
      Number(runner.requests.length) !== 2 ||
      runner.requests[1]?.main !== remote
    )
      throw new Error("default_async_redirect");
    api.dispatch({ type: "reset" });
    await wait(
      "default_reverse_blank",
      () => !api.conversation.sessionId && !api.draft,
    );
    await edit("native anchored");
    await choose(remote);
    await restoreDefault("codex");
    await save(remote);
    expect("codex");
    if (current().title !== "Codex · 下次发送时使用")
      throw new Error("default_native_anchor_label");
    await restoreDefault(remote);
    await save("codex");
    await restoreDefault("codex");
    await save(remote);
    runner.acceptTurn = false;
    await submit();
    await wait(
      "default_reverse_sent",
      () => !api.isBusy && api.draft === "native anchored",
    );
    const anchored = runner.requests[2];
    if (
      Number(runner.requests.length) !== 3 ||
      anchored?.main !== "codex" ||
      anchored.text !== "native anchored" ||
      anchored.selection ||
      anchored.handoff ||
      anchored.executor ||
      anchored.historySource !== "corax"
    )
      throw new Error("default_native_anchor_command");
    await verifyClearedDraft(() => api, runner, remote, wait);
  } finally {
    runner.releaseCreate?.();
    root.unmount();
    host.remove();
  }
}
