import type { SessionSummary } from "@corax/protocol";
import { project, sameProject } from "../runner/workspace.js";

type Binding = { sessionId?: string; threadId?: string };

export class WindowSelection {
  private readonly projects = new Map<string, Required<Binding>>();

  private active?: { key: string; sessionId?: string; threadId?: string };

  remember(workspace: string, { sessionId, threadId }: Binding) {
    const key = project(workspace);
    this.active = { key, sessionId, threadId };
    if (!sessionId || !threadId) return;
    this.projects.delete(key);
    this.projects.set(key, { sessionId, threadId });
    if (this.projects.size > 16)
      this.projects.delete(this.projects.keys().next().value!);
  }

  forget(workspace: string, id: string) {
    const key = project(workspace);
    if (this.projects.get(key)?.sessionId === id) this.projects.delete(key);
    if (this.active?.key === key && this.active.sessionId === id)
      this.active = { key };
  }
  verify(workspace: string, list: SessionSummary[]) {
    const seen = new Set<string>();
    for (const item of list) {
      if (!sameProject(workspace, item.workspace) || seen.has(item.id))
        throw new Error("history_unavailable");
      seen.add(item.id);
    }
  }

  replacement(workspace: string, list: SessionSummary[], paged: boolean) {
    this.verify(workspace, list);
    if (!this.active || this.active.key !== project(workspace))
      throw new Error("history_unavailable");
    const { sessionId, threadId } = this.active;
    if (!sessionId && !threadId) return;
    const row = list.find((item) => item.id === sessionId);
    if (!sessionId || !threadId || (row ? row.threadId !== threadId : !paged))
      throw new Error("history_unavailable");
    return { id: sessionId, threadId };
  }

  cold(workspace: string, list: SessionSummary[], paged = false) {
    this.verify(workspace, list);
    const prior = this.projects.get(project(workspace));
    const choice = prior && list.find((item) => item.id === prior.sessionId);
    if (choice && choice.threadId !== prior.threadId)
      throw new Error("history_unavailable");
    return (
      choice ??
      (prior && paged
        ? { id: prior.sessionId, threadId: prior.threadId }
        : list[0])
    );
  }
}

export function textOwner(
  workspace: string | undefined,
  runner: string | undefined,
  { sessionId, threadId }: Binding,
) {
  if (!workspace || !runner) return;
  if (!sessionId && !threadId)
    return JSON.stringify([project(workspace), runner]);
  return conversationScope(workspace, { sessionId, threadId });
}

export function conversationScope(
  workspace: string | undefined,
  { sessionId, threadId }: Binding,
) {
  if (workspace && sessionId && threadId)
    return JSON.stringify([project(workspace), sessionId, threadId]);
}
