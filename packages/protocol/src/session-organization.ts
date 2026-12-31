export type SessionMarks = {
  revision: number;
  pinned: boolean;
  favorite: boolean;
  archived: boolean;
};
export const organizationActions = [
  "pin",
  "unpin",
  "favorite",
  "unfavorite",
  "archive",
  "restore",
] as const;
export type OrganizationAction = (typeof organizationActions)[number];
export type SessionShelf =
  "recent" | "favorites" | "archived" | "reviews" | "outcomes";
export type InboxSummary = {
  kind: "review" | "failure" | "run" | "unread";
  ref: string;
  total: number;
};
export function isInboxSummary(value: unknown): value is InboxSummary {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  return (
    Object.keys(r).length === 3 &&
    (r.kind === "review" ||
      r.kind === "failure" ||
      r.kind === "run" ||
      r.kind === "unread") &&
    typeof r.ref === "string" &&
    r.ref.length > 0 &&
    r.ref.length <= 512 &&
    !/[\p{Cc}]/u.test(r.ref) &&
    Number.isSafeInteger(r.total) &&
    Number(r.total) > 0
  );
}
export const pinLimit = 20;
export function isSessionMarks(value: unknown): value is SessionMarks {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const m = value as Record<string, unknown>;
  return (
    Object.keys(m).length === 4 &&
    Number.isSafeInteger(m.revision) &&
    Number(m.revision) >= 0 &&
    typeof m.pinned === "boolean" &&
    typeof m.favorite === "boolean" &&
    typeof m.archived === "boolean" &&
    !(m.pinned && m.archived)
  );
}
export function nextMarks(
  current: SessionMarks,
  action: OrganizationAction,
): SessionMarks | undefined {
  const next = { ...current, revision: current.revision + 1 };
  if (current.archived) {
    if (action !== "restore") return;
    next.archived = false;
  } else if (action === "archive") {
    next.pinned = false;
    next.archived = true;
  } else if (action === (current.pinned ? "unpin" : "pin"))
    next.pinned = !current.pinned;
  else if (action === (current.favorite ? "unfavorite" : "favorite"))
    next.favorite = !current.favorite;
  else return;
  return next;
}
