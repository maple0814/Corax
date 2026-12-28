import { createElement, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  defaultPolicy,
  type ModelSelection,
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
} from "@corax/protocol";
import { useRunnerConversation } from "../src/app/use-conversation.js";
import { CoraxRunnerClient } from "../src/runner/client.js";
import { handoffForm } from "./handoff-options-window.js";

export const ids = { sessionId: "local-compact", threadId: "logical-compact" };
const selection = { id: "compact-fixture", effort: "medium" } as const;
const switched = { id: "stopped-fixture", effort: "high" } as const;
const failedSelection = { id: "failed-fixture", effort: "high" } as const;
export const reply = {
  version: 1,
  kind: "result",
  requestId: "fixture",
  ok: true,
} as const;
export class LocalClient extends CoraxRunnerClient {
  private ready?: () => void;
  sends: Extract<CoraxCommand, { type: "turn.send" }>[] = [];
  currentSelection?: ModelSelection = selection;
  unexpected: string[] = [];
  override get workspace() {
    return "local-compact-workspace";
  }
  override get instanceId() {
    return "local-compact-runner";
  }
  override get codexVersion() {
    return "0.177.4";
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
    command: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    switch (command.type) {
      case "session.list":
        return { ...reply, sessions: [] };
      case "models.list":
        return {
          ...reply,
          models: [
            {
              ...selection,
              name: "compact fixture",
              isDefault: true,
              defaultEffort: "medium",
              efforts: ["medium"],
            },
            {
              ...switched,
              name: "stopped fixture",
              isDefault: false,
              defaultEffort: "high",
              efforts: ["high"],
            },
            {
              ...failedSelection,
              name: "failed fixture",
              isDefault: false,
              defaultEffort: "high",
              efforts: ["high"],
            },
          ],
        };
      case "provider.manage":
        return {
          ...reply,
          providers: { providers: [], pending: false, plan: "", exec: "" },
        };
      case "policy.get":
        return { ...reply, policy: defaultPolicy };
      case "agent.profile":
        return {
          ...reply,
          profile: {
            version: 1,
            runtime: "codex",
            runtimeVersion: "0.177.4",
            instanceId: "codex:fixture",
            capabilities: ["readOnly", "stream", "compact"],
          },
        };
      case "session.status":
        return {
          ...reply,
          ...ids,
          ...(this.currentSelection
            ? { nativeSelection: this.currentSelection, compactReady: true }
            : {}),
        };
      case "turn.send":
        this.sends.push(command);
        return {
          ...reply,
          ...ids,
          ok: false,
          error: {
            code: "turn_rejected",
            message: "fixture keeps this view idle",
          },
        };
      default:
        if (
          command.type === "agent.handoff" ||
          command.type === "session.create"
        )
          this.unexpected.push(command.type);
        return {
          ...reply,
          ok: false,
          error: { code: "capability_unavailable", message: "fixture" },
        };
    }
  }
}
export async function verifyLocalCompact(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
  committed: () => void,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("local_compact_scope");
  const runner = new LocalClient();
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
  const edit = async (text: string) => {
    api.setDraft(text);
    await wait("local_compact_draft", () => api.draft === text);
  };
  try {
    root.render(createElement(Form));
    await wait(
      "local_compact_ready",
      () =>
        api?.runnerState === "ready" &&
        api.models.length &&
        api.profile?.capabilities.includes("compact"),
    );
    api.dispatch({
      type: "command_result",
      commandType: "session.open",
      result: { ...reply, ...ids, continuation: "local", readOnly: false },
    });
    await wait(
      "local_compact_open",
      () => api.conversation.sessionId === ids.sessionId,
    );
    api.dispatch({
      type: "runner_event",
      event: {
        version: 1,
        eventId: "local-start",
        seq: 1,
        type: "turn.started",
        ...ids,
        turnId: "local-first",
        occurredAt: new Date().toISOString(),
        payload: {
          source: "native",
          main: "codex",
          nativeSelection: selection,
        },
      },
    });
    api.dispatch({
      type: "runner_event",
      event: {
        version: 1,
        eventId: "local-end",
        seq: 2,
        type: "turn.completed",
        ...ids,
        turnId: "local-first",
        occurredAt: new Date().toISOString(),
        payload: {
          status: "completed",
          main: "codex",
          nativeSelection: selection,
        },
      },
    });
    await wait(
      "local_compact_bound",
      () =>
        !api.isBusy &&
        api.conversation.lastNativeSelection?.id === selection.id &&
        api.threadModel?.id === selection.id &&
        api.canCompact,
    );
    await edit("ordinary local follow-up");
    await api.sendTurn(api.draft);
    if (
      runner.sends.length !== 1 ||
      runner.sends[0].selection?.id !== selection.id
    )
      throw new Error("local_followup_lost_model");
    await wait("local_followup_idle", () => !api.isBusy);
    let seq = 2;
    for (const type of ["turn.interrupted", "turn.failed"] as const) {
      const current = type === "turn.failed" ? failedSelection : switched;
      runner.currentSelection = current;
      for (const eventType of ["turn.started", type] as const)
        api.dispatch({
          type: "runner_event",
          event: {
            version: 1,
            eventId: "model-" + ++seq,
            seq,
            type: eventType,
            ...ids,
            turnId: "switched-" + type,
            occurredAt: new Date().toISOString(),
            payload: {
              source: "native",
              main: "codex",
              nativeSelection: current,
            },
          },
        });
      await wait(
        "local_terminal_model_" + type.replace(".", "_"),
        () => !api.isBusy && api.conversation.turnStatus === type.slice(5),
      );
      await edit("continue after " + type);
      await api.sendTurn(api.draft);
      if (
        runner.sends.at(-1)?.selection?.id !== current.id ||
        runner.sends.at(-1)?.selection?.effort !== current.effort ||
        runner.sends.at(-1)?.sessionId !== ids.sessionId
      )
        throw new Error("local_terminal_restored_previous_model");
      await wait("local_terminal_followup_idle", () => !api.isBusy);
    }
    const beforeCompact = runner.sends.length;
    api.setModelSelection(selection);
    await wait(
      "local_compact_explicit",
      () => api.modelSelection?.id === selection.id,
    );
    await edit("/compact");
    await api.sendTurn(api.draft);
    if (runner.sends.length !== beforeCompact || api.draft !== "/compact")
      throw new Error("local_compact_changed_explicit_model");
    api.setModelSelection();
    await wait(
      "local_compact_follow",
      () => !api.modelSelection && api.canCompact,
    );
    await api.sendTurn(api.draft);
    if (runner.sends.length !== beforeCompact + 1)
      throw new Error("local_compact_not_dispatched");
    const compact = runner.sends.at(-1)!;
    if (
      compact.text !== "/compact" ||
      compact.selection ||
      compact.executor ||
      compact.handoff ||
      compact.historySource !== "corax" ||
      compact.sessionId !== ids.sessionId
    )
      throw new Error("local_compact_request_scope");
  } finally {
    root.unmount();
    host.remove();
  }
}
