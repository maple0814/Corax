import { createElement, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  remoteRef,
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
  type ModelSelection,
} from "@corax/protocol";
import { useRunnerConversation } from "../src/app/use-conversation.js";
import { translate } from "../src/i18n/index.js";
import { handoffForm } from "./handoff-options-window.js";
import { ids, reply } from "./local-compact-window.js";
import { known, RecoveryClient } from "./local-model-recovery-client.js";

class DelayedStatus extends RecoveryClient {
  hold = false;
  release?: () => void;
  override async command(
    command: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    if (command.type === "session.status" && this.hold)
      await new Promise<void>((resolve) => {
        this.release = resolve;
      });
    if (command.type === "agent.handoff")
      return {
        ...reply,
        sessionId: command.sessionId,
        handoff: {
          target: command.target,
          throughSeq: 4,
          summary: "fixture",
          digest: "d".repeat(64),
          truncated: false,
        },
      };
    return super.command(command);
  }
}

export async function verifyLocalModelRecovery(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
  committed: () => void,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("model_recovery_scope");
  const switched = { id: "stopped-fixture", effort: "high" } as const;
  for (const [stale, scenario] of [
    [{ id: "retired-model", effort: "medium" }, "retired"],
    [{ id: known.id, effort: "high" }, "removed-effort"],
    [switched, "online"],
    [switched, "restart"],
    [switched, "completed-switch"],
    [switched, "before-confirmation"],
    [{ id: "retired-model", effort: "high" }, "restart-retired"],
  ] as const) {
    const live = scenario === "online";
    const restart = scenario === "restart" || scenario === "completed-switch";
    const lost = scenario === "before-confirmation";
    const interrupted = restart || scenario === "restart-retired";
    const runner = live
      ? new DelayedStatus(stale, false)
      : new RecoveryClient(stale, lost ? "before-confirmation" : interrupted);
    runner.currentSelection = live ? known : undefined;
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
      return handoffForm(value);
    }
    const one = (selector: string) =>
      host.querySelector<HTMLButtonElement>(selector);
    const alert =
      '[data-testid="composer-routing"][data-routing-state="model-unavailable"]';
    const draft = "continue in this group";
    const matches = (selection?: ModelSelection) =>
      selection?.id === known.id && selection.effort === known.effort;
    try {
      root.render(createElement(Form));
      try {
        await wait(
          "recovery_ready",
          () => api?.runnerState === "ready" && api.models.length,
        );
      } catch (error) {
        throw new Error(
          `recovery_ready_${api?.runnerState ?? "unmounted"}_${api?.models.length ?? -1}_${api?.failure ?? "none"}_${runner.reads.join("-") || "no_reads"}`,
          { cause: error },
        );
      }
      if (lost) {
        const warning = () => host.querySelectorAll(".message-delivery");
        if (
          api.conversation.sessionId !== ids.sessionId ||
          runner.reads.join() !== "open,replay:0,replay:6" ||
          api.conversation.turnStatus !== "interrupted" ||
          api.conversation.runs[0]?.status !== "unconfirmed" ||
          api.conversation.runs[1]?.status !== "completed" ||
          api.conversation.messages.at(-1)?.id !== "lost" ||
          api.conversation.messages.at(-1)?.delivery !== "unknown" ||
          warning().length !== 1 ||
          warning()[0].textContent !== translate("zh-CN", "sendUnknown") ||
          !matches(api.threadModel) ||
          api.modelSelection ||
          api.canCompact ||
          api.isBusy ||
          api.draft ||
          !one(".model-picker-button")
            ?.getAttribute("aria-label")
            ?.includes("medium") ||
          runner.sends.length ||
          runner.unexpected.length
        )
          throw new Error("recovery_lost_receipt");
        api.setDraft(draft);
        await wait("recovery_lost_draft", () => api.draft === draft);
        one(".model-picker-button")!.click();
        const option = `.model-picker-option[title="${switched.id}"]`;
        await wait("recovery_lost_menu", () => one(option));
        one(option)!.click();
        await wait(
          "recovery_lost_choice",
          () => api.modelSelection?.id === switched.id,
        );
        if (runner.sends.length || api.draft !== draft)
          throw new Error("recovery_lost_resent");
        one(".send-button:enabled")!.click();
        await wait(
          "recovery_lost_followup",
          () => runner.sends.length && !api.isBusy && api.draft === draft,
        );
        const [sent] = runner.sends;
        if (
          Number(runner.sends.length) !== 1 ||
          runner.unexpected.length ||
          sent.sessionId !== ids.sessionId ||
          sent.historySource !== "corax" ||
          sent.main !== "codex" ||
          sent.selection?.id !== switched.id ||
          sent.selection.effort !== switched.effort ||
          sent.text !== draft ||
          sent.messageId === "lost" ||
          sent.handoff ||
          api.conversation.messages.find((m) => m.id === "lost")?.delivery !==
            "unknown"
        )
          throw new Error("recovery_lost_destination");
        continue;
      }
      if (
        api.conversation.sessionId !== ids.sessionId ||
        runner.reads.join() !==
          (interrupted ? "open,replay:0,replay:8" : "open,replay:0") ||
        (interrupted &&
          scenario !== "completed-switch" &&
          (api.conversation.messages.at(-1)?.text !== "unfinished" ||
            api.conversation.messages.at(-1)?.streaming ||
            api.canCompact ||
            api.conversation.turnStatus !== "interrupted"))
      )
        throw new Error(
          `recovery_cold_selection_${scenario}_${runner.reads.join("-")}_${api.threadModel?.id ?? "none"}_${api.conversation.messages.at(-1)?.text ?? "none"}_${api.conversation.turnStatus}`,
        );
      let seq = api.conversation.lastSequence;
      api.setDraft(draft);
      await wait(
        "recovery_draft",
        () =>
          !api.isBusy &&
          api.draft === draft &&
          api.conversation.lastNativeSelection?.id === stale.id &&
          (live ? matches(api.threadModel) : api.threadModel?.id === stale.id),
      );
      if (restart) {
        if (
          scenario === "completed-switch" &&
          JSON.stringify(
            api.conversation.messages
              .filter((message) => message.role === "user")
              .map((message) => message.text),
          ) !== JSON.stringify(["first", "second"])
        )
          throw new Error("restart_switch_history");
        if (
          api.modelSelection ||
          runner.sends.length ||
          !one(".model-picker-button")?.textContent?.includes(
            "Codex · stopped fixture",
          ) ||
          !one(".model-picker-button")
            ?.getAttribute("aria-label")
            ?.includes("high")
        )
          throw new Error("restart_model_display");
        one(".send-button:enabled")!.click();
        await wait(
          "restart_sent",
          () =>
            runner.sends.length &&
            !api.isBusy &&
            api.conversation.turnStatus === "idle",
        );
        const [sent] = runner.sends;
        if (
          runner.sends.length !== 1 ||
          sent.main !== "codex" ||
          sent.historySource !== "corax" ||
          sent.sessionId !== ids.sessionId ||
          sent.text !== draft ||
          sent.selection?.id !== switched.id ||
          sent.selection.effort !== switched.effort ||
          sent.handoff ||
          api.draft !== draft
        )
          throw new Error("restart_model_destination");
      } else if (!live) {
        await api.sendTurn(draft);
        if (runner.sends.length || api.draft !== draft || api.modelSelection)
          throw new Error("recovery_stale_dispatch");
        if (
          !one(".send-button:disabled") ||
          !one(alert)?.textContent?.includes(
            translate("zh-CN", "modelChoiceUnavailable"),
          ) ||
          one(`${alert} button`)
        )
          throw new Error("recovery_missing_notice");
        api.setDraft("/corax status");
        await wait(
          "recovery_local_command",
          () => api.draft === "/corax status" && one(".send-button:enabled"),
        );
        api.setDraft(draft);
        await wait("recovery_restore", () => api.draft === draft);
      }
      if (!live) {
        one(".model-picker-button")!.click();
        const option =
          stale.id === known.id
            ? ".model-effort-options button"
            : `.model-picker-option[title="${known.id}"]`;
        await wait("recovery_menu", () => one(option));
        one(option)!.click();
        await wait(
          "recovery_selection",
          () => matches(api.modelSelection) && !one(alert),
        );
      }
      if (
        !one(".model-picker-button")?.textContent?.includes(
          "Codex · compact fixture",
        ) ||
        !one(".model-picker-button")
          ?.getAttribute("aria-label")
          ?.includes("medium") ||
        api.draft !== draft
      )
        throw new Error("recovery_display");
      const before = restart ? 1 : 0;
      if (runner.sends.length !== before)
        throw new Error("recovery_selection_sent");
      one(".send-button:enabled")!.click();
      await wait(
        "recovery_sent",
        () =>
          runner.sends.length > before &&
          api.conversation.turnStatus === "idle" &&
          !api.isBusy &&
          api.draft === draft,
      );
      const sent = runner.sends[before];
      if (
        runner.sends.length !== before + 1 ||
        runner.unexpected.length ||
        sent.sessionId !== ids.sessionId ||
        sent.main !== "codex" ||
        sent.historySource !== "corax" ||
        sent.text !== draft ||
        !matches(sent.selection)
      )
        throw new Error("recovery_wrong_destination");
      if (runner instanceof DelayedStatus) {
        api.setModelSelection();
        await wait("recovery_clear_native", () => !api.modelSelection);
        runner.hold = true;
        const main = remoteRef(
          "22222222-2222-2222-2222-222222222222",
          "reader",
        );
        for (const type of ["turn.started", "turn.completed"] as const)
          api.dispatch({
            type: "runner_event",
            event: {
              version: 1,
              eventId: "remote-" + ++seq,
              seq,
              type,
              ...ids,
              turnId: "remote-turn",
              occurredAt: new Date().toISOString(),
              payload: { source: "api", main },
            },
          });
        await wait(
          "recovery_remote",
          () => api.conversation.main === main && runner.release && !api.isBusy,
        );
        // This case explicitly returns to Codex; following the group would
        // keep its API recipient and should never borrow a native snapshot.
        api.mainAgent.choose("codex");
        await wait(
          "recovery_return",
          () =>
            api.mainAgent.selected === "codex" &&
            api.threadModel?.id === stale.id,
        );
        const sending = api.sendTurn(draft);
        await wait("recovery_review", () => api.mainAgent.review);
        const prior = api.mainAgent.review!;
        runner.release!();
        await wait("recovery_new_snapshot", () => matches(api.threadModel));
        prior.resolve(true);
        await sending;
        if (
          api.mainAgent.review ||
          runner.sends.length !== 1 ||
          api.draft !== draft
        )
          throw new Error("recovery_reused_preview");
      }
    } finally {
      if (runner instanceof DelayedStatus) runner.release?.();
      root.unmount();
      host.remove();
    }
  }
}
