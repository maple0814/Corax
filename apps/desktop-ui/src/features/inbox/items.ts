import type {
  AgentProfile,
  SessionSummary,
  InboxSummary,
} from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { visibleUserInput } from "../conversation/user-input-projection.js";
import { approvalAvailable } from "../workbench/approval-projection.js";

export type Item = {
  id: string;
  thread: string;
  kind: InboxSummary["kind"] | "input" | "approval" | "handoff";
  ref: string;
  turn?: string;
  title?: string;
  expires?: number;
};
export type InboxTarget = Item & { key: string; path: string };
export const priority = {
  handoff: 0,
  input: 0,
  approval: 1,
  review: 2,
  run: 3,
  failure: 3,
  unread: 4,
};
export function liveItems(
  c: ConversationUiState,
  ready: boolean,
  profile?: AgentProfile,
  now = Date.now(),
): Item[] {
  const { sessionId: id, threadId: thread, turnId: turn } = c;
  if (
    !id ||
    !thread ||
    !turn ||
    !ready ||
    c.selectionBlocked ||
    c.historyReadOnly ||
    c.turnStatus !== "running" ||
    c.settledTurnIds.includes(turn)
  )
    return [];
  const items: Item[] = [];
  const question = visibleUserInput(c);
  if (
    question?.status === "pending" &&
    question.turnId === turn &&
    question.questions.length
  )
    items.push({ id, thread, turn, kind: "input", ref: question.inputId });
  for (const a of c.approvals) {
    const expires = Date.parse(a.expiresAt);
    if (expires > now && approvalAvailable(c, a, ready, profile))
      items.push({
        id,
        thread,
        turn,
        kind: "approval",
        ref: a.approvalId,
        expires,
      });
  }
  return items;
}
export function historyItem(s: SessionSummary): Item[] {
  if (!s.inbox || s.marks?.archived) return [];
  const { kind, ref } = s.inbox;
  return [{ id: s.id, thread: s.threadId, title: s.title, kind, ref }];
}
