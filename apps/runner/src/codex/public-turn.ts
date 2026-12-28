import { isRecord } from "./rpc.js";
import {
  internalPrompt,
  standaloneRequest,
} from "../security/history-visibility.js";
import type { ImportedHistory } from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";

type Message = ImportedHistory["messages"][number];
function segments(item: Record<string, unknown>): string[] | undefined {
  if (item.content === undefined && typeof item.text === "string")
    return [item.text];
  if (!Array.isArray(item.content) || item.text !== undefined) return;
  const parts: string[] = [];
  for (const piece of item.content as unknown[]) {
    if (
      !isRecord(piece) ||
      piece.type !== "text" ||
      typeof piece.text !== "string"
    )
      return;
    parts.push(piece.text);
  }
  return parts;
}

// Classify the complete turn before a reverse scan or a byte cap can detach
// an internal answer from the prompt that made it private.
export function publicTurn(items: unknown[]) {
  const messages: Message[] = [];
  let truncated = false;
  if (!items.every(isRecord)) return;
  const users = items.filter((i) => i.type === "userMessage");
  for (const item of items) {
    if (item.type !== "userMessage" && item.type !== "agentMessage") continue;
    if (item.type === "userMessage") {
      const parts = segments(item);
      if (!parts?.length) return { messages: [], truncated: true };
      const text = parts.join("\n");
      if (
        parts.some(internalPrompt) ||
        internalPrompt(parts.join("")) ||
        internalPrompt(text)
      ) {
        const request =
          parts.length === 1 && users.length === 1
            ? standaloneRequest(text)
            : undefined;
        const visible: Message[] = request
          ? [{ role: "user", text: request }]
          : [];
        return { messages: visible, truncated: true };
      }
      if (!text.trim()) return { messages: [], truncated: true };
      messages.push({ role: "user", text });
    } else if (
      typeof item.text === "string" &&
      item.text.trim() &&
      !internalPrompt(item.text)
    ) {
      messages.push({ role: "assistant", text: item.text });
    } else truncated = true;
  }
  return { messages, truncated };
}

export function safePublicTurn(items: unknown[]) {
  const visible = publicTurn(items);
  if (!visible) return;
  const filtered = visible.truncated;
  for (const message of visible.messages) {
    const safe = redactSensitiveText(message.text, 8000).slice(0, 8192);
    if (safe !== message.text) visible.truncated = true;
    message.text = safe;
  }
  return { ...visible, filtered };
}
