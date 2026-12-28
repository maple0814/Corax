import type {
  AttemptCommand,
  CoraxCommandResultEnvelope,
} from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { attemptKey } from "./workflow-attempts.js";
import { acceptsIntervention } from "./run-controls.js";
import { controlReceipt, type RunTarget, type StopStatus } from "./run-stop.js";

type Request = { status: StopStatus };
export type AttemptSender = (
  command: AttemptCommand,
) => Promise<CoraxCommandResultEnvelope>;

// The conversation, not the open panel, owns in-flight operations. Once a
// stopping fact arrives it supersedes all local feedback for that attempt.
export class AttemptFeedback {
  private readonly requests = new Map<string, Request>();
  private scope?: string;
  private ready = false;

  clear() {
    this.scope = undefined;
    this.ready = false;
    this.requests.clear();
  }
  snapshot(target?: RunTarget) {
    if (!target || target.key !== this.scope || !this.requests.size) return;
    return new Map(
      [...this.requests].map(([key, request]) => [key, request.status]),
    );
  }
  guard(target?: RunTarget) {
    const seen = new Map(this.scope === target?.key ? this.requests : []);
    return (cmd: AttemptCommand) => {
      const key = attemptKey(cmd.runId, cmd.stepId, cmd.attempt);
      return (
        this.scope === target?.key && this.requests.get(key) === seen.get(key)
      );
    };
  }
  retain(
    target: RunTarget | undefined,
    view: ConversationUiState,
    ready: boolean,
  ) {
    let changed = false;
    if (this.scope !== target?.key) this.requests.clear();
    this.scope = target?.key;
    this.ready = ready;
    for (const [key, request] of this.requests) {
      if (
        !view.instances?.some(
          (row) => row.key === key && !row.end && row.state === "running",
        )
      ) {
        this.requests.delete(key);
        changed = true;
      } else if (!ready && request.status === "sending") {
        this.requests.set(key, { status: "unknown" });
        changed = true;
      }
    }
    return changed;
  }
  async send(
    target: RunTarget,
    view: ConversationUiState,
    command: AttemptCommand,
    issue: AttemptSender,
    connected: () => boolean,
    refresh: () => void,
  ) {
    const key = attemptKey(command.runId, command.stepId, command.attempt);
    const previous = this.requests.get(key);
    if (
      !this.ready ||
      this.scope !== target.key ||
      !connected() ||
      (previous && previous.status !== "refused") ||
      !acceptsIntervention(view, command)
    )
      return false;
    const request: Request = { status: "sending" };
    this.requests.set(key, request);
    refresh();
    let status: StopStatus = "unknown";
    try {
      const result = await issue(command);
      if (connected()) status = controlReceipt(target, result);
    } catch {
      // A dropped response cannot establish whether the worker stopped.
    }
    if (this.requests.get(key) !== request) return false;
    this.requests.set(key, { status });
    refresh();
    return status === "accepted";
  }
}
