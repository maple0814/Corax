import type { TranscriptPage } from "@corax/protocol";

export const SESSION_PREVIEW_LIMIT = 280;

export function sessionReplyPreview(page: TranscriptPage): string | undefined {
  const messages = page.messages;
  const latest = messages.at(-1);
  if (
    !latest ||
    latest.role !== "assistant" ||
    latest.streaming ||
    latest.incomplete
  )
    return undefined;

  const answer = latest.replyTurnId
    ? messages.filter(
        (message) =>
          message.role === "assistant" &&
          message.replyTurnId === latest.replyTurnId,
      )
    : [latest];
  if (!page.complete && latest.replyTurnId && answer[0]?.id === messages[0]?.id)
    return undefined;
  if (answer.some((message) => message.streaming || message.incomplete))
    return undefined;

  const text = answer
    .map((message) => message.text.trim())
    .filter(Boolean)
    .join("\n\n");
  if (!text) return undefined;
  const characters = Array.from(text);
  return characters.length > SESSION_PREVIEW_LIMIT
    ? `${characters.slice(0, SESSION_PREVIEW_LIMIT).join("").trimEnd()}…`
    : text;
}
