import { isIdentifier } from "./identifier.js";

export const TRANSCRIPT_PAGE_LIMIT = 32;
export const MAX_TRANSCRIPT_BYTES = 512 * 1024;

export type TranscriptMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  firstSeq: number;
  lastSeq?: number;
  replyTurnId?: string;
  imported?: true;
  streaming?: true;
  incomplete?: "stopped" | "failed" | "unconfirmed";
};

export type TranscriptPage = {
  messages: TranscriptMessage[];
  throughSeq: number;
  beforeSeq?: number;
  complete: boolean;
};

export type TranscriptCommand = {
  type: "session.transcript";
  sessionId: string;
  threadId: string;
  beforeSeq?: number;
};

export function isTranscriptCommand(
  value: Record<string, unknown>,
): value is Record<string, unknown> & TranscriptCommand {
  return (
    value.type === "session.transcript" &&
    isIdentifier(value.sessionId) &&
    isIdentifier(value.threadId) &&
    Object.keys(value).every((key) =>
      ["type", "sessionId", "threadId", "beforeSeq"].includes(key),
    ) &&
    (value.beforeSeq === undefined ||
      (Number.isSafeInteger(value.beforeSeq) && Number(value.beforeSeq) > 0))
  );
}

export function isTranscriptPage(value: unknown): value is TranscriptPage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const page = value as Record<string, unknown>;
  if (
    !Array.isArray(page.messages) ||
    page.messages.length > TRANSCRIPT_PAGE_LIMIT * 128 ||
    !Number.isSafeInteger(page.throughSeq) ||
    Number(page.throughSeq) < 0 ||
    typeof page.complete !== "boolean" ||
    Object.keys(page).some(
      (key) =>
        !["messages", "throughSeq", "beforeSeq", "complete"].includes(key),
    ) ||
    (page.beforeSeq !== undefined &&
      (!Number.isSafeInteger(page.beforeSeq) || Number(page.beforeSeq) <= 0))
  )
    return false;

  const ids = new Set<string>();
  let previous = 0;
  let bytes = 2;
  for (const candidate of page.messages) {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate))
      return false;
    const message = candidate as Record<string, unknown>;
    if (
      typeof message.id !== "string" ||
      message.id.length < 1 ||
      message.id.length > 512 ||
      ids.has(message.id) ||
      (message.role !== "user" && message.role !== "assistant") ||
      typeof message.text !== "string" ||
      !Number.isSafeInteger(message.firstSeq) ||
      Number(message.firstSeq) < 1 ||
      Number(message.firstSeq) > Number(page.throughSeq) ||
      Number(message.firstSeq) < previous ||
      (message.lastSeq !== undefined &&
        (!Number.isSafeInteger(message.lastSeq) ||
          Number(message.lastSeq) < Number(message.firstSeq) ||
          Number(message.lastSeq) > Number(page.throughSeq))) ||
      (message.replyTurnId !== undefined &&
        (!isIdentifier(message.replyTurnId) || message.role !== "assistant")) ||
      (message.imported !== undefined &&
        (message.imported !== true || message.replyTurnId !== undefined)) ||
      (message.streaming !== undefined &&
        (message.streaming !== true || message.role !== "assistant")) ||
      (message.incomplete !== undefined &&
        (!["stopped", "failed", "unconfirmed"].includes(
          String(message.incomplete),
        ) ||
          message.role !== "assistant" ||
          message.streaming === true)) ||
      Object.keys(message).some(
        (key) =>
          ![
            "id",
            "role",
            "text",
            "firstSeq",
            "lastSeq",
            "replyTurnId",
            "imported",
            "streaming",
            "incomplete",
          ].includes(key),
      )
    )
      return false;
    ids.add(message.id);
    previous = Number(message.firstSeq);
    bytes += new TextEncoder().encode(JSON.stringify(candidate)).byteLength + 1;
    if (bytes > MAX_TRANSCRIPT_BYTES) return false;
  }
  return (
    (page.complete && page.beforeSeq === undefined) ||
    (!page.complete &&
      page.messages.length > 0 &&
      page.beforeSeq === page.messages[0]!.firstSeq)
  );
}
