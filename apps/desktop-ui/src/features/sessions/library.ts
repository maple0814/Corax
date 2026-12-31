import {
  nextMarks,
  type SessionSummary,
  type SessionCursor,
  type OrganizationAction,
  type SessionShelf,
} from "@corax/protocol";
import type { CoraxRunnerClient } from "../../runner/client.js";
import { sameProject } from "../../runner/workspace.js";
import { HistoryPages } from "../../app/history-pages.js";
export type Collection = "favorites" | "archived";
export type Library = {
  change: (row: SessionSummary, action: OrganizationAction) => Promise<void>;
  list: (
    shelf: SessionShelf,
    before?: SessionCursor,
  ) => Promise<{ rows: SessionSummary[]; next?: SessionCursor }>;
};
export async function collectionPage(
  runner: CoraxRunnerClient,
  shelf: SessionShelf,
  before?: SessionCursor,
) {
  const workspace = runner.workspace,
    connected = runner.connectionGuard();
  if (!workspace) throw Error("desk_scope");
  const result = await runner.command({
    type: "session.list",
    includeTitles: true,
    shelf,
    page: { limit: 20, ...(before ? { before } : {}) },
  });
  const rows = result.sessions;
  if (
    !connected() ||
    runner.workspace !== workspace ||
    !result.ok ||
    !rows ||
    rows.length > 20 ||
    rows.some(
      (s) =>
        !sameProject(workspace, s.workspace) ||
        !s.marks ||
        (shelf === "archived"
          ? !s.marks.archived
          : s.marks.archived ||
            (shelf === "recent"
              ? s.marks.pinned
              : shelf === "favorites"
                ? !s.marks.favorite
                : !s.inbox ||
                  (shelf === "reviews") !== (s.inbox.kind === "review") ||
                  s.inbox.total < rows.length ||
                  (s.inbox.kind === "unread" &&
                    (!s.unreadSeq || String(s.unreadSeq) !== s.inbox.ref)))),
    )
  )
    throw Error("desk_scope");
  new HistoryPages().record(rows, result.nextSessionCursor, before);
  return { rows, next: result.nextSessionCursor };
}
export async function organize(
  runner: CoraxRunnerClient,
  row: SessionSummary,
  action: OrganizationAction,
) {
  const { id: group, threadId: thread, marks } = row;
  const workspace = runner.workspace,
    connected = runner.connectionGuard();
  if (!workspace || !sameProject(workspace, row.workspace) || !marks)
    throw Error("desk_scope");
  const next = nextMarks(marks, action);
  if (!next) throw Error("desk_conflict");
  const result = await runner.command({
    type: "desk.action",
    request: {
      kind: "organize",
      group,
      thread,
      action,
      revision: marks.revision,
    },
  });
  const saved = result.desk;
  if (
    !connected() ||
    runner.workspace !== workspace ||
    !result.ok ||
    saved?.kind !== "organize" ||
    saved.group !== group ||
    saved.thread !== thread ||
    saved.marks.revision !== next.revision ||
    saved.marks.archived !== next.archived ||
    saved.marks.pinned !== next.pinned ||
    saved.marks.favorite !== next.favorite
  )
    throw Error(result.error?.code ?? "desk_conflict");
  return saved.marks;
}
