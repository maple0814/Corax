export function revisionSummary(review: string, changes: readonly string[]) {
  return `${review} · ${changes.join(" · ") || "—"}`;
}
