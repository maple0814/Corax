import type {
  ConversationMessage,
  ConversationTurnTiming,
} from "../../app/conversation-state.js";

/**
 * Returns final assistant outputs for turns with a confirmed completed result.
 * The last assistant item for a turn owns the copy action; partial or uncertain
 * output must not make an earlier message look like that turn's final answer.
 */
export function finalAssistantMessageIds(
  messages: readonly ConversationMessage[],
  timings: readonly ConversationTurnTiming[],
): ReadonlySet<string> {
  const completedTurns = new Set(
    timings
      .filter((timing) => timing.outcome === "completed")
      .map((timing) => timing.turnId),
  );
  const finalByTurn = new Map<string, ConversationMessage>();
  for (const message of messages) {
    if (
      message.role === "assistant" &&
      message.replyTurnId &&
      completedTurns.has(message.replyTurnId)
    )
      finalByTurn.set(message.replyTurnId, message);
  }
  return new Set(
    [...finalByTurn.values()]
      .filter(
        (message) =>
          !message.streaming &&
          !message.incomplete &&
          !message.delivery &&
          message.text.length > 0,
      )
      .map((message) => message.id),
  );
}

export function completedTurnEndedAt(
  message: ConversationMessage,
  timings: readonly ConversationTurnTiming[],
): string | undefined {
  if (message.role !== "assistant" || !message.replyTurnId) return;
  const timing = timings.find((entry) => entry.turnId === message.replyTurnId);
  return timing?.outcome === "completed" ? timing.endedAt : undefined;
}
