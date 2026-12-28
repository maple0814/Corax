import { isIdentifier, record } from "@corax/protocol";
import type { CodexNotification } from "../codex/rpc.js";
import { StreamRedaction } from "../security/stream-redaction.js";

// A native plan is public reply text, never a Corax proposal. Prefer deltas;
// an item delivered only at completion is a bounded fallback, not a second copy.
export class NativePlanOutput {
  private readonly items = new Map<string, "streaming" | "done">();
  private readonly stream: StreamRedaction;
  constructor(publish: (text: string, id?: string) => void) {
    this.stream = new StreamRedaction(publish);
  }
  accept({ method, params }: CodexNotification) {
    const item = record(params.item) ? params.item : undefined;
    const id = params.itemId ?? item?.id;
    if (
      !isIdentifier(id) ||
      this.items.get(id) === "done" ||
      (!this.items.has(id) && this.items.size >= 32)
    )
      return;
    if (
      method === "item/plan/delta" &&
      typeof params.delta === "string" &&
      params.delta &&
      (!item || item.type === "plan")
    ) {
      this.items.set(id, "streaming");
      this.stream.push(params.delta, id);
    } else if (method === "item/completed" && item?.type === "plan") {
      if (!this.items.has(id) && typeof item.text === "string")
        this.stream.push(item.text, id);
      this.items.set(id, "done");
      this.stream.finish(id);
    }
  }
  finish() {
    this.stream.finishAll();
  }
}
