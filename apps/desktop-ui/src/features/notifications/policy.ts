export const categories = [
  "input",
  "approval",
  "review",
  "completed",
  "failed",
] as const;
export type Category = (typeof categories)[number];
export type NoticePreferences = Record<Category, boolean> & {
  enabled: boolean;
  quiet: boolean;
  start: string;
  end: string;
};
export const defaultNotices: NoticePreferences = {
  enabled: false,
  input: true,
  approval: true,
  review: true,
  completed: true,
  failed: true,
  quiet: false,
  start: "22:00",
  end: "08:00",
};
export function validTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}
export function decodeNotices(raw: Record<string, unknown>): NoticePreferences {
  const result = { ...defaultNotices };
  for (const key of [...categories, "enabled", "quiet"] as const) {
    const value = raw[key];
    if (typeof value === "boolean") result[key] = value;
  }
  for (const key of ["start", "end"] as const) {
    const value = raw[key];
    if (validTime(value)) result[key] = value;
  }
  return result;
}
export function allows(
  p: NoticePreferences,
  category: Category,
  viewing: boolean,
  date: Date,
) {
  if (!p.enabled || !p[category] || viewing) return false;
  if (!p.quiet) return true;
  const time = [date.getHours(), date.getMinutes()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return p.start < p.end
    ? time < p.start || time >= p.end
    : time >= p.end && time < p.start;
}
