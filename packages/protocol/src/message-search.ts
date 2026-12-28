import { isIdentifier } from "./identifier.js";

export type MessageSearchCommand = {
  type: "session.search";
  query: string;
  before?: number;
};
export type MessageHit = {
  id: string;
  threadId: string;
  seq: number;
  occurredAt: string;
  excerpt: string;
};
export type MessageSearchPage = {
  workspace: string;
  hits: MessageHit[];
  nextBefore?: number;
};
export const messageHitLimit = 5;
const sequence = (value: unknown): value is number =>
  Number.isSafeInteger(value) && Number(value) > 0;
function plain(value: unknown, limit: number): value is string {
  return (
    typeof value === "string" &&
    !!value &&
    value.length <= limit &&
    value === value.trim() &&
    !/[\p{Cc}\p{Bidi_Control}\p{Cs}]/u.test(value)
  );
}
export const isMessageQuery = (value: unknown): value is string =>
  plain(value, 128);
export function isMessageSearchCommand(v: Record<string, unknown>) {
  return (
    v.type === "session.search" &&
    isMessageQuery(v.query) &&
    Object.keys(v).every((k) => ["type", "query", "before"].includes(k)) &&
    (!("before" in v) || sequence(v.before))
  );
}
export function isMessageSearchPage(
  value: unknown,
): value is MessageSearchPage {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (
    typeof v.workspace !== "string" ||
    !v.workspace.trim() ||
    v.workspace.length > 4096 ||
    v.workspace.includes("\0") ||
    !Array.isArray(v.hits) ||
    v.hits.length > messageHitLimit ||
    !Object.keys(v).every((k) =>
      ["workspace", "hits", "nextBefore"].includes(k),
    )
  )
    return false;
  const seen = new Set<string>();
  let previous = Infinity;
  for (const hit of v.hits) {
    if (
      !hit ||
      typeof hit !== "object" ||
      Array.isArray(hit) ||
      Object.keys(hit).length !== 5 ||
      !isIdentifier(hit.id) ||
      !isIdentifier(hit.threadId) ||
      seen.has(hit.id) ||
      !sequence(hit.seq) ||
      hit.seq >= previous ||
      !plain(hit.excerpt, 160) ||
      typeof hit.occurredAt !== "string" ||
      hit.occurredAt.length > 40 ||
      !Number.isFinite(Date.parse(hit.occurredAt))
    )
      return false;
    previous = hit.seq;
    seen.add(hit.id);
  }
  return (
    !("nextBefore" in v) || (sequence(v.nextBefore) && v.nextBefore <= previous)
  );
}
