import {
  isCoraxCommand,
  type ContextReference,
  type ModelSelection,
} from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
export type QueuedMessage = {
  id: string;
  text: string;
  materials: ContextReference[];
  target: string;
  model?: ModelSelection;
};
export type Queue = {
  items: QueuedMessage[];
  after: string;
  paused?: boolean;
  sending?: string;
};
export function queuedInput(text: string, materials: ContextReference[]) {
  return (
    !text.trimStart().startsWith("/") &&
    isCoraxCommand({
      type: "turn.send",
      historySource: "corax",
      messageId: "queued",
      sessionId: "group",
      text,
      ...(materials.length ? { materials } : {}),
    })
  );
}
export function reorder(items: QueuedMessage[], id: string, by: -1 | 1) {
  const i = items.findIndex((item) => item.id === id);
  if (i < 0 || !items[i + by]) return items;
  const next = items.slice();
  next.splice(i + by, 0, ...next.splice(i, 1));
  return next;
}
export function queueAction(
  queue: Queue,
  conversation: ConversationUiState,
  target: string | undefined,
) {
  if (queue.paused || !queue.items.length || queue.sending) return "wait";
  if (!target || queue.items[0].target !== target) return "pause";
  const last = conversation.turnTimings.at(-1);
  if (!last || last.turnId !== queue.after) return "pause";
  if (
    conversation.turnStatus === "running" &&
    !last.outcome &&
    conversation.turnId === last.turnId
  )
    return "wait";
  return conversation.turnStatus === "completed" &&
    last.outcome === "completed" &&
    last.terminalSeq
    ? "send"
    : "pause";
}
