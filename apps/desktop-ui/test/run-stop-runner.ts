import {
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
  type CoraxEvent,
  defaultPolicy,
} from "@corax/protocol";
import { CoraxRunnerClient } from "../src/runner/client.js";
import { retryFixture } from "./workflow-retry-fixture.js";
export const reply = {
  version: 1,
  kind: "result",
  requestId: "test",
  ok: true,
} as const;
const now = "2026-12-24T00:00:00Z";
const scope = { sessionId: "s", threadId: "root" };
export const deny = {
  ...reply,
  ok: false,
  error: { code: "run_refused", message: "refused" },
};
export class StopRunner extends CoraxRunnerClient {
  generation = 0;
  sent: CoraxCommand[] = [];
  unexpected = 0;
  private seq = 0;
  private state?: Parameters<CoraxRunnerClient["onState"]>[0];
  private emit?: Parameters<CoraxRunnerClient["onEvent"]>[0];
  settle?: (r: CoraxCommandResultEnvelope) => void;
  override get workspace() {
    return "/fixture";
  }
  override get instanceId() {
    return "fixture";
  }
  override onState(cb: Parameters<CoraxRunnerClient["onState"]>[0]) {
    this.state = cb;
  }
  override onEvent(cb: Parameters<CoraxRunnerClient["onEvent"]>[0]) {
    this.emit = cb;
  }
  override async connect() {
    this.generation++;
    this.state?.("ready");
  }
  override disconnect() {
    this.generation++;
    this.state?.("disconnected");
  }
  override connectionGuard() {
    const g = this.generation;
    return () => g === this.generation;
  }
  post(
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    ids: Pick<CoraxEvent, "turnId" | "itemId"> = {},
  ) {
    const seq = ++this.seq;
    this.emit?.(
      {
        type,
        payload,
        version: 1,
        seq,
        eventId: "event" + seq,
        ...scope,
        ...ids,
        occurredAt: now,
      },
      false,
      true,
    );
  }
  override async restoreSession() {
    if (this.seq) return;
    const c = retryFixture(5);
    this.post("plan.reviewed", c.plans![0]);
    for (const fact of c.facts!) this.post("run.fact", fact);
  }
  override async command(
    cmd: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    switch (cmd.type) {
      case "desk.action":
        if (
          cmd.request.kind === "load" &&
          cmd.request.group === scope.sessionId &&
          cmd.request.thread === scope.threadId
        )
          return {
            ...reply,
            desk: {
              kind: "load",
              revision: 0,
              items: [],
              references: [],
              notes: [],
            },
          };
        this.unexpected++;
        return { ...reply, ok: false };
      case "session.list":
        return {
          ...reply,
          sessions: [
            {
              id: "s",
              threadId: "root",
              workspace: this.workspace,
              status: "idle",
              createdAt: now,
              updatedAt: now,
            },
          ],
        };
      case "session.transcript":
        return {
          ...reply,
          ...scope,
          transcript: { messages: [], throughSeq: this.seq, complete: true },
        };
      case "session.open":
        return { ...reply, ...scope, readOnly: false, continuation: "local" };
      case "policy.get":
        return { ...reply, policy: defaultPolicy };
      case "session.status":
        return { ...reply, ...scope };
      case "channel.manage":
      case "models.list":
      case "agent.profile":
      case "provider.manage":
      case "workspace.status":
        return { ...reply, ok: false };
      case "run.cancel":
        this.sent.push(cmd);
        return new Promise((resolve) => {
          this.settle = resolve;
        });
      default:
        this.unexpected++;
        return { ...reply, ok: false };
    }
  }
}
