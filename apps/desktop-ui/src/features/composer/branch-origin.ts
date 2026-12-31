import type { Anchor } from "@corax/protocol";
import type { ProjectNavigation } from "../../app/ProjectHost.js";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { canVisit, currentLocation, visit } from "../global-search/visit.js";

// Resolve in the originating project only. Never substitute a different
// session sharing a title or a message from the same imported batch.
export function branchOrigin(
  projects: ProjectNavigation,
  c: ConversationUiState,
  source: Anchor | undefined,
  clear: () => void,
) {
  const project = projects.rows.find((p) => p.key === projects.active);
  if (
    !source ||
    !project ||
    !c.sessionId ||
    !c.threadId ||
    source.group === c.sessionId ||
    project.selectedId !== c.sessionId ||
    project.selectedThread !== c.threadId ||
    c.selectionBlocked
  )
    return;
  const target = {
    key: project.key,
    path: project.path,
    id: source.group,
    thread: source.thread,
    seq: source.seq,
    sourceMessage: source.message,
  };
  if (!canVisit(projects, target)) return;
  return () => {
    const back = currentLocation(projects, c);
    if (!back) return;
    clear();
    projects.goToInbox?.();
    visit(projects, target, back);
  };
}
