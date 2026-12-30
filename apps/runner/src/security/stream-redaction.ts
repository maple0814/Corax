import {
  couldStartSecret,
  redactSensitiveText,
  sensitivePrefix,
} from "./redaction.js";

const nativeBoundary = /[\s，。！？；]/u;
const chatBoundary = /[\s，。！？；\p{Script=Han}]/u;

function publicWord(word: string, key: string) {
  if (!/^[A-Za-z]{1,64}$/.test(word) || couldStartSecret(word)) return false;
  for (let i = 0; i < word.length; i++) {
    if (key.startsWith(word.slice(i))) return false;
  }
  return true;
}
const maxItems = 32;
type Item = { pending: string; held: boolean; truncated: boolean };
type Publish = (delta: string, itemId?: string) => void;

// One instance per active turn. Only a complete, filtered prefix reaches the event sink.
export class StreamRedaction {
  private readonly items = new Map<string | undefined, Item>();
  private overflow = false;

  constructor(
    private readonly publish: Publish,
    private readonly providerKey?: string,
  ) {}

  private get maxPending() {
    return this.providerKey ? 65536 : 16_384;
  }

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
    if (item.pending.length + delta.length > this.maxPending) {
      item.truncated = true;
      item.pending = "";
      this.publish("[TRUNCATED]", itemId);
      return;
    }
    item.pending += delta;
    if (item.held) return;
    const boundaryChar = this.providerKey ? chatBoundary : nativeBoundary;
    if (!boundaryChar.test(delta)) {
      if (this.providerKey && publicWord(item.pending, this.providerKey)) {
        this.publish(item.pending, itemId);
        item.pending = "";
      }
      return;
    }
    const suspect = item.pending.search(sensitivePrefix);
    const prefix = suspect < 0 ? item.pending : item.pending.slice(0, suspect);
    let boundary = prefix.length;
    while (boundary && !boundaryChar.test(prefix.charAt(boundary - 1)))
      boundary--;
    item.held = suspect >= 0;
    if (boundary <= 0) return;
    const complete = item.pending.slice(0, boundary);
    item.pending = item.pending.slice(boundary);
    this.publish(redactSensitiveText(complete, this.maxPending), itemId);
  }

  finish(itemId?: string): void {
    const item = this.items.get(itemId);
    this.items.delete(itemId);
    if (item?.pending)
      this.publish(redactSensitiveText(item.pending, this.maxPending), itemId);
  }

  finishAll(): void {
    for (const id of this.items.keys()) this.finish(id);
  }
}
