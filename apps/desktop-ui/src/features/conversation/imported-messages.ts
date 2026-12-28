import type { ImportedHistory } from "@corax/protocol";
import type { ConversationMessage } from "../../app/conversation-state.js";

export function importedMessages(
  eventId: string,
  history: ImportedHistory,
): ConversationMessage[] {
  return history.messages.map(({ role, text }, index) => ({
    id: `${eventId}:${index}`,
    role,
    text,
    imported: true,
  }));
}

// A fragment's local display ID is not a send ID, even if the strings match.
export function transcriptKey(message: ConversationMessage) {
  return `${message.imported ? "history" : message.role}:${message.id}`;
}

export function localSend(message: ConversationMessage) {
  return message.role === "user" && !message.imported;
}

// A sync can append a whole exchange while a local receipt is outstanding.
// Never reach back past a local reply to settle an earlier send.
export function pendingRow(messages: ConversationMessage[]) {
  let index = messages.length - 1;
  while (index >= 0 && messages[index].imported) index--;
  return index >= 0 && localSend(messages[index]) ? index : -1;
}

export function mismatchedStart(messages: ConversationMessage[], id: unknown) {
  const pending = messages[pendingRow(messages)];
  return !!pending && pending.id !== id;
}
