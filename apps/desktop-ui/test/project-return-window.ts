import { createElement, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import type { CoraxCommand, CoraxCommandResultEnvelope } from "@corax/protocol";
import { useRunnerConversation } from "../src/app/use-conversation.js";
import { CoraxRunnerClient } from "../src/runner/client.js";
import { verifyConnectionReceipts } from "./connection-receipts-window.js";

const a = "/fixture/a/callback";
const b = "/fixture/b/callback";
const reply = {
  version: 1,
  kind: "result",
  requestId: "fixture",
  ok: true,
} as const;

// Both projects intentionally have identical group AND logical thread IDs.
// This checks the window's ownership rules without opening a system picker.
class ProjectRunner extends CoraxRunnerClient {
  private ready?: () => void;
  private generation = 0;
  private root = a;
  next = b;
  rejectClose = true;
  rejectReplay = false;
  opens: string[] = [];
  replays: string[] = [];
  unexpected = 0;
  override get workspace() {
    return this.root;
  }
  override get instanceId() {
    return `project-${this.generation}`;
  }
  override onState(listener: Parameters<CoraxRunnerClient["onState"]>[0]) {
    this.ready = () => listener("ready");
  }
  override async chooseWorkspace() {
    if (this.next !== a && this.next !== b) throw new Error(this.next);
    return this.next;
  }
  override async connect(selected?: string) {
    if (selected) this.root = selected;
    this.generation++;
    this.ready?.();
  }
  override connectionGuard() {
    const generation = this.generation;
    return () => generation === this.generation;
  }
  override async restoreSession(id: string, thread: string) {
    if (thread !== `logic-${id}`) this.unexpected++;
    this.replays.push(`${this.root}:${id}`);
    if (this.rejectReplay) throw new Error("event_replay_incomplete");
  }
  override async command(
    cmd: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    switch (cmd.type) {
      case "session.list":
        return {
          ...reply,
          sessions: ["latest", "older"].map((id) => ({
            id,
            workspace: this.root,
            threadId: `logic-${id}`,
            status: "idle",
            createdAt: "2026-12-24T00:00:00Z",
            updatedAt:
              id === "latest" ? "2026-12-24T00:00:01Z" : "2026-12-24T00:00:00Z",
          })),
        };
      case "session.open":
        this.opens.push(`${this.root}:${cmd.sessionId}`);
        return {
          ...reply,
          sessionId: cmd.sessionId,
          threadId: `logic-${cmd.sessionId}`,
          readOnly: false,
        };
      case "session.close":
        return { ...reply, sessionId: cmd.sessionId, ok: !this.rejectClose };
      case "session.status":
      case "models.list":
      case "policy.get":
      case "agent.profile":
      case "workspace.status":
      case "provider.manage":
        return { ...reply, ok: false };
      default:
        this.unexpected++;
        return { ...reply, ok: false };
    }
  }
}

export async function verifyProjectReturn(
  wait: (name: string, predicate: () => unknown) => Promise<void>,
  committed: () => void,
) {
  if (!import.meta.env.DEV || import.meta.env.VITE_CORAX_WINDOW_TEST !== "1")
    throw new Error("project_fixture_scope");
  await verifyConnectionReceipts(wait, committed);
  const runner = new ProjectRunner();
  const root = createRoot(document.createElement("div"));
  let api!: ReturnType<typeof useRunnerConversation>;
  function Form() {
    const value = useRunnerConversation(runner);
    useLayoutEffect(() => {
      api = value;
      committed();
    });
    return null;
  }
  const ready = (project: string, id?: string) =>
    api?.runnerState === "ready" &&
    api.workspace === project &&
    api.conversation.sessionId === id &&
    !api.workspaceSelecting;
  const switchTo = async (project: string, id: string, text: string) => {
    runner.next = project;
    if (!(await api.selectWorkspace()))
      throw new Error("project_switch_failed");
    await wait("project_reopened", () => ready(project, id));
    if (
      api.draft !== text ||
      api.modelSelection ||
      api.mainAgent.selected !== "codex"
    )
      throw new Error("project_selection_leak");
  };
  try {
    root.render(createElement(Form));
    await wait("project_initial", () => ready(a, "latest"));
    await api.openSession("older");
    await wait("project_older", () => ready(a, "older"));
    api.setDraft("note A");
    api.setModelSelection({ id: "pending" });
    await wait(
      "project_edit",
      () => api.draft === "note A" && api.modelSelection,
    );
    const staleEdit = api.setDraft;
    for (const code of ["workspace_selection_cancelled", "workspace_invalid"]) {
      runner.next = code;
      if (await api.selectWorkspace())
        throw new Error("project_cancel_accepted");
      await wait(
        "project_cancel",
        () =>
          ready(a, "older") &&
          (code !== "workspace_invalid" ||
            api.workspaceFailure === "workspaceInvalid"),
      );
      if (api.draft !== "note A" || !api.modelSelection)
        throw new Error("project_cancel_lost");
    }
    await switchTo(b, "latest", "");
    await api.openSession("older");
    await wait("project_collision", () => ready(b, "older"));
    if (api.draft) throw new Error("project_draft_crossover");
    api.setDraft("note B");
    staleEdit("late A");
    await wait("project_second", () => api.draft === "note B");
    await switchTo(a, "older", "note A");
    staleEdit("late replacement");
    api.setDraft((previous) => previous + " verified");
    await wait("project_stale_edit", () => api.draft === "note A verified");
    runner.next = "runner_start_failed";
    if (await api.selectWorkspace())
      throw new Error("project_failure_accepted");
    await wait(
      "project_detached",
      () =>
        api.runnerState === "disconnected" &&
        !api.workspace &&
        !api.draft &&
        !api.conversation.sessionId,
    );
    await switchTo(b, "older", "note B");
    runner.rejectReplay = true;
    await api.openSession("latest");
    await wait(
      "project_broken",
      () => api.runnerState === "error" && api.failure === "historyUnavailable",
    );
    runner.rejectReplay = false;
    await switchTo(b, "older", "note B");
    await api.newConversation();
    await wait(
      "project_close_refused",
      () =>
        api.conversation.error && ready(b, "older") && api.draft === "note B",
    );
    runner.rejectClose = false;
    await api.newConversation();
    await wait("project_blank", () => ready(b) && api.draft === "");
    await api.openSession("older");
    await wait(
      "project_note_restored",
      () => ready(b, "older") && api.draft === "note B",
    );
    api.setDraft("x".repeat(65537));
    await wait("project_oversized", () => api.draft.length === 65537);
    await api.openSession("latest");
    await wait("project_other", () => ready(b, "latest"));
    await api.openSession("older");
    await wait("project_no_copy", () => ready(b, "older") && !api.draft);
    const expected = [
      [a, "latest"],
      [a, "older"],
      [b, "latest"],
      [b, "older"],
      [a, "older"],
      [b, "older"],
      [b, "latest"],
      [b, "older"],
      [b, "older"],
      [b, "latest"],
      [b, "older"],
    ]
      .map(([project, id]) => `${project}:${id}`)
      .join();
    if (
      runner.unexpected ||
      runner.opens.join() !== expected ||
      runner.replays.join() !== expected
    )
      throw new Error("project_unexpected_dispatch");
  } finally {
    root.unmount();
  }
}
