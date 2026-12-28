import type { SessionSummary } from "@corax/protocol";
import { sameProject } from "../runner/workspace.js";

export type ImportSelection = {
  title: string;
  listed?: SessionSummary;
  cached?: SessionSummary;
};
export type HistoryTarget = {
  sessionId: string;
  threadId?: string;
  imported?: ImportSelection;
};

// An unchanged import need not have moved into the most recent five. Only a
// successful local open can supply the missing identity, never the title.
export function reloadTarget(
  id: string,
  title: string | undefined,
  first: SessionSummary[],
  previous: SessionSummary[],
  selected: { sessionId?: string; threadId?: string },
): HistoryTarget {
  const listed = first.find((row) => row.id === id);
  const cached = previous.find((row) => row.id === id);
  const threadId = listed?.threadId ?? cached?.threadId;
  if (
    (!listed && title === undefined) ||
    (selected.sessionId === id &&
      (!selected.threadId || (threadId && threadId !== selected.threadId)))
  )
    throw new Error("history_unavailable");
  return {
    sessionId: id,
    threadId: selected.sessionId === id ? selected.threadId : threadId,
    ...(title === undefined ? {} : { imported: { title, listed, cached } }),
  };
}

export function matchesImport(
  selection: ImportSelection,
  opened: SessionSummary | undefined,
  workspace: string | undefined,
) {
  const identity = opened ?? selection.listed;
  return (
    !!identity &&
    !!workspace &&
    sameProject(identity.workspace, workspace) &&
    [selection.listed, selection.cached].every(
      (row) =>
        !row ||
        (row.id === identity.id &&
          row.threadId === identity.threadId &&
          row.createdAt === identity.createdAt &&
          sameProject(row.workspace, workspace)),
    )
  );
}
