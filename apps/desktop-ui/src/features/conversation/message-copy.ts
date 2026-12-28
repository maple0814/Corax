import type { ConversationMessage } from "../../app/conversation-state.js";

/**
 * Returns the only assistant message that may expose the conversation-level
 * copy action. A running assistant message keeps the action hidden until its
 * final text has been received.
 */
export function finalAssistantMessageId(
  messages: readonly ConversationMessage[],
): string | undefined {
  const lastAssistant = [...messages]
    .reverse()
    .find((message) => message.role === "assistant");

  if (!lastAssistant || lastAssistant.streaming || !lastAssistant.text) {
    return undefined;
  }
  return lastAssistant.id;
}
