import { redactSensitiveText, sensitivePrefix } from "./redaction.js";

const maxPending = 16_384;
const maxItems = 32;
type Item = { pending: string; held: boolean; truncated: boolean };
type Publish = (delta: string, itemId?: string) => void;

// One instance per active turn. Only a complete, filtered prefix reaches the event sink.
export class StreamRedaction {
  private readonly items = new Map<string | undefined, Item>();
  private overflow = false;

  constructor(private readonly publish: Publish) {}

  push(delta: string, itemId?: string): void {
    if (!delta || this.overflow) return;
    const item = this.items.get(itemId) ?? {
      pending: "",
      held: false,
      truncated: false,
    };
    if (item.truncated) return;
    if (!this.items.has(itemId) && this.items.size >= maxItems) {
      this.overflow = true;
      this.items.clear();
      this.publish("[TRUNCATED]", itemId);
      return;
    }
    this.items.set(itemId, item);
    if (item.pending.length + delta.length > maxPending) {
      item.truncated = true;
      item.pending = "";
      this.publish("[TRUNCATED]", itemId);
      return;
    }
    item.pending += delta;
    if (item.held || !/[\s，。！？；]/u.test(delta)) return;
    const suspect = item.pending.search(sensitivePrefix);
    const prefix = suspect < 0 ? item.pending : item.pending.slice(0, suspect);
    let boundary = prefix.length;
    while (boundary && !/[\s，。！？；]/u.test(prefix.charAt(boundary - 1)))
      boundary--;
    item.held = suspect >= 0;
    if (boundary <= 0) return;
    const complete = item.pending.slice(0, boundary);
    item.pending = item.pending.slice(boundary);
    this.publish(redactSensitiveText(complete, maxPending), itemId);
  }

  finish(itemId?: string): void {
    const item = this.items.get(itemId);
    this.items.delete(itemId);
    if (item?.pending)
      this.publish(redactSensitiveText(item.pending, maxPending), itemId);
  }

  finishAll(): void {
    for (const id of this.items.keys()) this.finish(id);
  }
}
