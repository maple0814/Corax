import { createElement as h, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  defaultPolicy,
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
} from "@corax/protocol";
import { useRunnerConversation } from "../src/app/use-conversation.js";
import { NativeHistory } from "../src/features/workbench/NativeHistory.js";
import { translate } from "../src/i18n/index.js";
import { CoraxRunnerClient } from "../src/runner/client.js";

const reply = {
  version: 1,
  kind: "result",
  requestId: "test",
  ok: true,
} as const;
const group = { sessionId: "group", threadId: "thread" };
class DelayedDirectory extends CoraxRunnerClient {
  private ready?: () => void;
  generation = 0;
  previews = 0;
  unexpected = 0;
  settle?: () => void;
  late?: () => void;
  stale?: () => void;
  override get workspace() {
    return "/fixture";
  }
  override get codexVersion() {
    return "0.177.4";
  }
  override get instanceId() {
    return "runner";
  }
  override onState(listener: Parameters<CoraxRunnerClient["onState"]>[0]) {
    this.ready = () => listener("ready");
  }
  override async connect() {
    this.generation++;
    this.ready?.();
  }
  override connectionGuard() {
    const generation = this.generation;
    return () => this.generation === generation;
  }
  override async restoreSession() {}
  override async command(
    cmd: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    switch (cmd.type) {
      case "session.list":
        return {
          ...reply,
          sessions: [
            {
              id: group.sessionId,
              threadId: group.threadId,
              workspace: this.workspace,
              status: "idle",
              createdAt: "2026-12-24T00:00:00Z",
              updatedAt: "2026-12-24T00:00:00Z",
            },
          ],
        };
      case "session.open":
        return { ...reply, ...group, readOnly: true, continuation: "rebuild" };
      case "provider.manage":
        return { ...reply, ok: false };
      case "policy.get":
        if (this.generation === 2)
          await new Promise<void>((resolve) => {
            this.late = resolve;
          });
        return { ...reply, policy: defaultPolicy };
      case "policy.set":
        return { ...reply, policy: cmd.policy };
      case "workspace.status":
        if (this.generation === 2) {
          await new Promise<void>((resolve) => {
            this.stale = resolve;
          });
          return { ...reply, gitBranch: "superseded" };
        }
        if (this.generation > 2) throw new Error("unavailable");
        return { ...reply, gitBranch: "first" };
      case "models.list":
        if (this.generation === 1) {
          await new Promise<void>((resolve) => {
            this.settle = resolve;
          });
          throw new Error("directory_timeout");
        }
        return {
          ...reply,
          apiEnabled: true,
          models: [
            {
              id: "current",
              name: "current",
              isDefault: true,
              efforts: ["low"],
              defaultEffort: "low",
            },
          ],
        };
      case "agent.profile":
        if (this.generation === 2) throw new Error("unavailable");
        return {
          ...reply,
          profile: {
            version: 1,
            runtime: "codex",
            runtimeVersion: this.codexVersion,
            instanceId: "codex:fixture",
            capabilities: ["history", "resume"],
          },
        };
      case "history.preview":
        this.previews++;
        return {
          ...reply,
          sessionId: group.sessionId,
          rebuild: { summary: "preview", digest: "a".repeat(64) },
        };
      default:
        this.unexpected++;
        return { ...reply, ok: false };
    }
  }
}

export async function verifyConnectionReceipts(
  wait: (key: string, predicate: () => unknown) => Promise<void>,
  committed: () => void,
) {
  const runner = new DelayedDirectory();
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
    return h(NativeHistory, {
      api: value,
      t: (key) => translate("zh-CN", key),
    });
  }
  const preview = () =>
    [...host.querySelectorAll<HTMLButtonElement>("button:enabled")].find(
      (b) => b.textContent === "预览续聊摘要",
    );
  const parallel = () => api.policy?.parallel;
  try {
    root.render(h(Form));
    await wait(
      "catalog_group",
      () =>
        api?.runnerState === "ready" &&
        api.conversation.continuation === "rebuild" &&
        runner.settle,
    );
    if (
      !preview() ||
      !api.policy ||
      api.gitBranch !== "first" ||
      runner.previews
    )
      throw new Error("catalog_delayed_preview");
    preview()!.click();
    await wait(
      "catalog_open_preview",
      () =>
        document.querySelector("dialog[open] pre")?.textContent === "preview",
    );
    document
      .querySelector<HTMLButtonElement>(
        "dialog.workbench-dialog[open] header button",
      )!
      .click();
    runner.settle?.();
    api.setDraft("waiting");
    await wait(
      "catalog_dismiss",
      () => api.draft === "waiting" && !document.querySelector("dialog[open]"),
    );
    if (
      !preview() ||
      api.apiEnabled ||
      api.models.length ||
      runner.previews !== 1
    )
      throw new Error("catalog_timeout_preview");
    api.reconnect();
    await wait(
      "catalog_reconnected",
      () =>
        runner.late &&
        api.runnerState === "ready" &&
        api.models[0]?.id === "current",
    );
    if (
      preview() ||
      api.profile ||
      api.gitBranch ||
      api.policy ||
      !api.apiEnabled
    )
      throw new Error("catalog_stale_profile");
    await api.savePolicy({ ...defaultPolicy, parallel: 2 });
    await wait("catalog_saved", () => api.policy?.parallel === 2);
    runner.late?.();
    api.setDraft("edited");
    await wait("catalog_edited", () => api.draft === "edited");
    if (parallel() !== 2 || runner.unexpected || runner.previews !== 1)
      throw new Error("catalog_stale_policy");
    api.reconnect();
    await wait(
      "catalog_next_connection",
      () => runner.generation === 3 && preview() && api.runnerState === "ready",
    );
    runner.stale?.();
    api.setDraft("verified");
    await wait("catalog_after_stale", () => api.draft === "verified");
    if (
      api.gitBranch ||
      !runner.stale ||
      !preview() ||
      runner.unexpected ||
      runner.previews !== 1
    )
      throw new Error("catalog_connection_leak");
  } finally {
    runner.stale?.();
    runner.settle?.();
    runner.late?.();
    root.unmount();
    host.remove();
  }
}
