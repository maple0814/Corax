import { MAX_ACTIVITY_OUTPUT_BYTES, type ActivityItem } from "@corax/protocol";
import { activityText, previewBytes } from "../../security/activity-text.js";
import { sensitivePrefix } from "../../security/redaction.js";

type Tool = Exclude<ActivityItem, { kind: "output" | "diagnostic" }>;
export type ActivityInput =
  | { itemId: string; delta: string }
  | { itemId: string; tool: Tool; commandKey?: string; aggregate?: string };
type Entry = {
  kind: Tool["kind"];
  commandKey?: string;
  finished: boolean;
  pending: string;
  received: number;
  published: number;
  chunks: number;
  truncated: boolean;
};

const MAX_ITEMS = 32;
const MAX_TURN_BYTES = 32 * 1024;
const MAX_CHUNKS = 32;

// Owned by one active turn. Finished IDs stay reserved so late output cannot reopen them.
export class TurnActivity {
  private readonly items = new Map<string, Entry>();
  private overflow = false;
  private bytes = 0;
  constructor(
    private readonly publish: (id: string, activity: ActivityItem) => void,
  ) {}

  accept(input: ActivityInput): void {
    const { itemId } = input;
    let entry = this.items.get(itemId);
    if (entry?.finished) return;
    if ("delta" in input) {
      if (entry?.kind === "command") this.push(itemId, entry, input.delta);
      return;
    }
    const { tool, aggregate } = input;
    const commandKey =
      tool.kind === "command" ? (input.commandKey ?? tool.command) : undefined;
    if (
      entry &&
      ((entry.kind !== tool.kind &&
        !(entry.kind === "mcp_tool" && tool.kind === "computer_use")) ||
        entry.commandKey !== commandKey ||
        tool.status === "running")
    )
      return;
    if (!entry) {
      if (this.items.size >= MAX_ITEMS) {
        if (!this.overflow)
          this.publish(itemId, { kind: "diagnostic", code: "activity_limit" });
        this.overflow = true;
        return;
      }
      entry = {
        kind: tool.kind,
        commandKey,
        finished: false,
        pending: "",
        received: 0,
        published: 0,
        chunks: 0,
        truncated: false,
      };
      this.items.set(itemId, entry);
    }
    this.publish(itemId, tool);
    if (tool.status !== "running") {
      if (tool.kind === "command" && !entry.received && aggregate)
        this.push(itemId, entry, aggregate);
      const incomplete =
        !!aggregate && entry.received < Buffer.byteLength(aggregate);
      if (tool.kind === "command") this.flush(itemId, entry, true, incomplete);
      entry.finished = true;
    }
  }

  finish(): void {
    for (const [id, entry] of this.items) this.flush(id, entry, true);
    this.items.clear();
  }

  private push(id: string, entry: Entry, delta: string): void {
    if (entry.truncated) return;
    const room = MAX_ACTIVITY_OUTPUT_BYTES * 2 - entry.received;
    const chunk = previewBytes(delta, room);
    entry.received += Buffer.byteLength(chunk);
    entry.pending += chunk;
    if (chunk !== delta) this.flush(id, entry, true, true);
    else if (delta.includes("\n")) this.flush(id, entry, false);
  }

  private flush(
    id: string,
    entry: Entry,
    final: boolean,
    overflow = false,
  ): void {
    if (entry.truncated || (!entry.pending && !overflow)) return;
    // A value, quoted field or PEM block may continue past a newline in the next frame.
    const end = final
      ? entry.pending.length
      : entry.pending.lastIndexOf("\n") + 1;
    if (
      !final &&
      (sensitivePrefix.test(entry.pending) || entry.chunks >= MAX_CHUNKS - 1)
    )
      return;
    const clean = activityText(entry.pending.slice(0, end));
    entry.pending = entry.pending.slice(end);
    const room = Math.min(
      MAX_ACTIVITY_OUTPUT_BYTES - entry.published,
      MAX_TURN_BYTES - this.bytes,
    );
    const delta = previewBytes(clean, room);
    entry.truncated = overflow || delta !== clean;
    if (entry.truncated) entry.pending = "";
    if (!delta && !entry.truncated) return;
    const bytes = Buffer.byteLength(delta);
    entry.published += bytes;
    this.bytes += bytes;
    entry.chunks++;
    this.publish(id, { kind: "output", delta, truncated: entry.truncated });
  }
}
