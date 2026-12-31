import type { ProjectNavigation } from "../../app/ProjectHost.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
export type Destination = {
  key: string;
  path: string;
  id: string;
  thread: string;
  seq?: number;
  // Raw history ID; message is the display key used for scroll restoration.
  sourceMessage?: string;
  bookmark?: true;
  offset?: number;
  message?: string;
  bottom?: true;
};
export type SearchVisit = {
  target: Destination;
  back?: Destination;
  returning?: boolean;
};
export function currentLocation(
  projects: ProjectNavigation,
  c: ConversationUiState,
): Destination | undefined {
  const p = projects.rows.find((p) => p.key === projects.active);
  if (!p || !c.sessionId || !c.threadId) return;
  const origin = {
    key: p.key,
    path: p.path,
    id: c.sessionId,
    thread: c.threadId,
  };
  const node = document.querySelector<HTMLElement>(".work-column .transcript");
  if (!node || node.scrollTop >= -2) return { ...origin, bottom: true };
  const top = node.getBoundingClientRect().top;
  const row = Array.from(
    node.querySelectorAll<HTMLElement>("[data-message-id]"),
  ).find((r) => r.getBoundingClientRect().bottom > top);
  if (!row) return origin;
  return {
    ...origin,
    message: row.dataset.messageId,
    offset: row.getBoundingClientRect().top - top,
  };
}
export function canVisit(projects: ProjectNavigation, target: Destination) {
  const p = projects.rows.find(
    (p) => p.key === target.key && p.path === target.path,
  );
  const known = p?.sessions.find((s) => s.id === target.id);
  return (
    !!p?.ready &&
    !p.busy &&
    !p.sessionPage.busy &&
    !projects.pending &&
    (!known || (!known.marks?.archived && known.threadId === target.thread))
  );
}
export function visit(
  projects: ProjectNavigation,
  target: Destination,
  back?: Destination,
  returning = false,
) {
  if (!canVisit(projects, target)) return;
  projects.setVisit?.(
    target.seq || returning ? { target, back, returning } : undefined,
  );
  projects.selectSession(target.key, target.id, target.thread);
}
