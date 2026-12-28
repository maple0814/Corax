import { createHash } from "node:crypto";
import { isIdentifier } from "@corax/protocol";
import { safePublicTurn } from "./public-turn.js";

function begin(thread: string, turn: string) {
  return createHash("sha256").update(
    JSON.stringify(["public:v1", thread, turn]),
  );
}

export function publicDigest(thread: string, turn: string, items: unknown[]) {
  const view = safePublicTurn(items);
  if (!view) return;
  const hash = begin(thread, turn);
  for (const message of view.messages) hash.update(JSON.stringify(message));
  return hash.update(String(view.truncated)).digest("hex");
}

// IDs are local to this stream. Only the ordered, redacted public projection
// goes into the digest. No copy of an item body survives its notification.
export class PublicReceipt {
  private readonly hash;
  private readonly seen = new Map<
    string,
    "userMessage" | "agentMessage" | "done"
  >();
  private questionOnly = false;
  private truncated = false;
  private completed = 0;
  private invalid = false;

  constructor(
    private readonly thread: string,
    private readonly turn: string,
  ) {
    this.hash = begin(thread, turn);
  }

  observe(
    method: string,
    id: string | undefined,
    item?: Record<string, unknown>,
  ) {
    if (this.invalid) return;
    const type =
      method === "item/agentMessage/delta" ? "agentMessage" : item?.type;
    if (type !== "userMessage" && type !== "agentMessage") return;
    if (
      !isIdentifier(id) ||
      (this.seen.has(id) ? this.seen.get(id) !== type : this.seen.size >= 128)
    ) {
      this.invalid = true;
      return;
    }
    if (method !== "item/completed") {
      this.seen.set(id, type);
      return;
    }
    this.seen.set(id, "done");
    if ((this.completed++ === 0) !== (type === "userMessage")) {
      this.invalid = true;
      return;
    }
    // A wrapped reference prompt may expose its standalone question only.
    if (this.questionOnly) return;
    const view = safePublicTurn([item]);
    if (view?.messages.length !== 1) {
      this.invalid = true;
      return;
    }
    this.questionOnly = type === "userMessage" && view.filtered;
    this.truncated ||= view.truncated;
    this.hash.update(JSON.stringify(view.messages[0]));
  }

  finish(items: unknown) {
    if (this.invalid || this.completed < 2 || this.completed !== this.seen.size)
      return;
    const digest = this.hash.update(String(this.truncated)).digest("hex");
    if (
      items !== undefined &&
      (!Array.isArray(items) ||
        (items.length &&
          publicDigest(this.thread, this.turn, items) !== digest))
    )
      return;
    return { nativeId: this.thread, digest };
  }
}
