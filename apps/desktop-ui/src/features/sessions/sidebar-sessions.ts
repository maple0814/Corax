import { newestFirst } from "../../app/history-pages.js";
import type { SessionRow } from "../../app/session-labels.js";
import type { GeneralPreferences } from "../preferences/model.js";

// Presentation order applies to loaded rows only. History cursors remain newest-first.
export function sidebarSessions(
  sessions: readonly SessionRow[],
  {
    sessionSort,
    showCompleted,
  }: Pick<GeneralPreferences, "sessionSort" | "showCompleted">,
  current: string | undefined,
  searching: boolean,
) {
  return sessions
    .filter(
      (row) =>
        !row.marks?.archived &&
        (showCompleted ||
          searching ||
          row.status !== "closed" ||
          row.id === current ||
          row.marks?.pinned ||
          row.hasDraft ||
          row.unreadSeq),
    )
    .sort(sessionSort === "recent" ? newestFirst : (a, b) => newestFirst(b, a));
}
