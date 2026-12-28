import { isIdentifier } from "./identifier.js";
export type SessionCursor = { updatedAt: string; id: string };
export type SessionPage = { limit: number; before?: SessionCursor };
export function isSessionCursor(value: unknown): value is SessionCursor {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    Object.keys(v).length === 2 &&
    isIdentifier(v.id) &&
    typeof v.updatedAt === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v.updatedAt) &&
    Number.isFinite(Date.parse(v.updatedAt)) &&
    new Date(v.updatedAt).toISOString() === v.updatedAt
  );
}
export function isSessionPage(value: unknown): value is SessionPage {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    Object.keys(v).every((k) => k === "limit" || k === "before") &&
    Number.isInteger(v.limit) &&
    Number(v.limit) >= 1 &&
    Number(v.limit) <= 100 &&
    (v.before === undefined || isSessionCursor(v.before))
  );
}
