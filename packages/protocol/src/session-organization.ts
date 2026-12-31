export type SessionMarks = {
  revision: number;
  pinned: boolean;
  favorite: boolean;
  archived: boolean;
};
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
