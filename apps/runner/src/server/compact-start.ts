import { nativeKey, record, type Usage } from "@corax/protocol";
import type { CodexNotification } from "../codex/app-server.js";
import { decodeUsage } from "./agent-observer.js";

export const usageFrame = (
  threadId: string,
  turnId: string,
  usage: Usage,
): CodexNotification => ({
  method: "thread/tokenUsage/updated",
  params: {
    threadId,
    turnId,
    tokenUsage: {
      last: { inputTokens: usage.input },
      total: { totalTokens: usage.total },
      modelContextWindow: usage.window,
    },
  },
});

// The compact RPC does not name its turn. Hold only the public envelope
// fields until we have both a submission and a matching native item.
export class CompactStart {
  private submitted = false;
  private turn?: string;
  private item?: string;
  private invalid = false;
  private ended = false;
  private readonly frames: CodexNotification[] = [];
  constructor(
    private readonly fresh: (id: string) => boolean,
    private readonly publish: (
      turn: string,
      frames: CodexNotification[],
    ) => void,
  ) {}
  submittedOrUncertain() {
    this.submitted = true;
    this.flush();
  }
  accept({ method, params: p }: CodexNotification) {
    if (this.invalid || this.ended || !nativeKey(p.threadId)) return;
    const { threadId, item, turn } = p;
    const turnId = record(turn) ? turn.id : p.turnId;
    if (!nativeKey(turnId)) return;
    if (this.frames.length >= 32) {
      this.invalid = true;
      return;
    }
    if (method === "turn/started") {
      if (!record(turn) || turn.status !== "inProgress" || !this.fresh(turnId))
        return;
      if (this.turn && this.turn !== turnId) this.invalid = true;
      if (this.turn) return;
      this.turn = turnId;
      return;
    }
    if (turnId !== this.turn) return;
    if (method === "item/started" || method === "item/completed") {
      if (
        !record(item) ||
        item.type !== "contextCompaction" ||
        !nativeKey(item.id) ||
        p.turnId !== turnId
      ) {
        this.invalid = true;
        return;
      }
      if (method === "item/started") this.item = item.id;
      this.frames.push({
        method,
        params: { threadId, turnId, item: { type: item.type, id: item.id } },
      });
    } else if (
      method === "turn/completed" &&
      record(turn) &&
      ["completed", "failed", "interrupted"].some((x) => x === turn.status)
    ) {
      this.ended = true;
      this.frames.push({
        method,
        params: { threadId, turn: { id: turnId, status: turn.status } },
      });
    } else if (method === "thread/tokenUsage/updated") {
      const usage = decodeUsage(p.tokenUsage);
      if (usage) this.frames.push(usageFrame(threadId, turnId, usage));
    } else if (method.startsWith("item/")) this.invalid = true;
    this.flush();
  }
  private flush() {
    // An unpaired terminal can only settle as failed/interrupted. Publish
    // synchronously so an unpaired start is never an interrupt target.
    if (
      this.submitted &&
      !this.invalid &&
      this.turn &&
      (this.item || this.ended)
    ) {
      this.invalid = true;
      this.publish(this.turn, this.frames);
    }
  }
}
