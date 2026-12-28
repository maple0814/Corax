import type { CoraxCommandResultEnvelope, RunCommand } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { cancellableRun } from "./run-controls.js";

export type StopStatus = "sending" | "accepted" | "unknown" | "refused";
type Client = { workspace?: string; instanceId?: string };
export function runStopTarget(client: Client, c: ConversationUiState) {
  const { workspace, instanceId } = client;
  const { sessionId, threadId } = c;
  const run = cancellableRun(c);
  if (!workspace || !instanceId || !sessionId || !threadId || !run) return;
  const { runId, revisionId, hash } = run;
  return {
    key: JSON.stringify([
      workspace,
      instanceId,
      sessionId,
      threadId,
      runId,
      revisionId,
      hash,
    ]),
    threadId,
    command: { type: "run.cancel", sessionId, revisionId, hash } as const,
  };
}
export type RunTarget = NonNullable<ReturnType<typeof runStopTarget>>;
export function controlReceipt(
  target: RunTarget,
  result: CoraxCommandResultEnvelope,
): StopStatus {
  if (
    (result.sessionId !== undefined &&
      result.sessionId !== target.command.sessionId) ||
    (result.threadId !== undefined && result.threadId !== target.threadId)
  )
    return "unknown";
  if (!result.ok && result.error?.code === "run_refused") return "refused";
  return result.ok &&
    !result.error &&
    result.sessionId === target.command.sessionId
    ? "accepted"
    : "unknown";
}

// Only one run can be selected. This lock covers the interval before React
// commits and outlives a socket, but never becomes part of the run journal.
export class RunStop {
  private key?: string;
  private ready = false;
  private pending?: { status: StopStatus };
  guard(target?: RunTarget) {
    const issued = this.key === target?.key ? this.pending : undefined;
    return () => this.key === target?.key && this.pending === issued;
  }
  status(target?: RunTarget) {
    return target && this.key === target.key ? this.pending?.status : undefined;
  }
  retain(target: RunTarget | undefined, ready: boolean) {
    if (this.key !== target?.key) this.pending = undefined;
    this.key = target?.key;
    this.ready = ready;
    if (!ready && this.pending?.status === "sending")
      this.pending = { status: "unknown" };
  }
  async request(
    target: RunTarget,
    issue: (command: RunCommand) => Promise<CoraxCommandResultEnvelope>,
    connected: () => boolean,
    refresh: () => void,
  ) {
    if (
      !this.ready ||
      this.key !== target.key ||
      !connected() ||
      (this.pending && this.pending.status !== "refused")
    )
      return;
    const request: { status: StopStatus } = { status: "sending" };
    this.pending = request;
    refresh();
    let status: StopStatus = "unknown";
    try {
      const result = await issue(target.command);
      if (connected()) status = controlReceipt(target, result);
    } catch {
      // The Runner may have stopped the run before the response was lost.
    }
    if (this.pending !== request) return;
    this.pending = { status };
    refresh();
  }
}
