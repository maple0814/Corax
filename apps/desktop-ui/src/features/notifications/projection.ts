import type { CoraxEvent } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { Item } from "../inbox/items.js";
import type { Category } from "./policy.js";
export type Signal = { category: Category; item: Item; runId?: string };
// Only called after sequence, scope and direct-delivery checks in the reducer.
export function signalFor(
  before: ConversationUiState,
  c: ConversationUiState,
  e: CoraxEvent,
): Signal | undefined {
  const { sessionId: id, threadId: thread } = c;
  if (
    !id ||
    !thread ||
    c.historyReadOnly ||
    c.selectionBlocked ||
    e.sessionId !== id ||
    e.threadId !== thread
  )
    return;
  const turn = e.turnId;
  switch (e.type) {
    case "user_input.requested":
    case "approval.requested": {
      if (
        !turn ||
        turn !== c.turnId ||
        (e.type === "approval.requested"
          ? before.approvals === c.approvals
          : before.userInputs === c.userInputs)
      )
        return;
      const kind = e.type === "approval.requested" ? "approval" : "input";
      const ref =
        kind === "approval" ? e.payload.approvalId : e.payload.inputId;
      if (typeof ref === "string")
        return { category: kind, item: { id, thread, turn, kind, ref } };
      return;
    }
    case "plan.revised": {
      const plan = c.plans?.at(-1);
      if (
        plan &&
        plan.revision.sessionId === id &&
        c.plans !== before.plans &&
        !plan.review &&
        !c.invalidPlan
      )
        return {
          category: "review",
          item: { id, thread, kind: "review", ref: plan.revision.revisionId },
        };
      return;
    }
    case "run.fact": {
      const f = c.facts?.at(-1);
      if (
        f &&
        !c.runGaps?.includes(f.revisionId) &&
        before.facts !== c.facts &&
        !f.stepId &&
        (f.state === "completed" || f.state === "failed")
      )
        return {
          category: f.state,
          runId: f.runId,
          item: { id, thread, kind: "run", ref: f.revisionId },
        };
      return;
    }
    case "turn.completed":
    case "turn.failed": {
      if (
        !turn ||
        turn !== before.turnId ||
        before.settledTurnIds.includes(turn) ||
        c.turnId ||
        c.orchestrationTurnIds.includes(turn)
      )
        return;
      if (e.type === "turn.failed" && c.turnStatus === "failed")
        return {
          category: "failed",
          item: { id, thread, kind: "failure", ref: turn },
        };
      if (
        e.type === "turn.completed" &&
        c.turnStatus === "completed" &&
        c.messages.some(
          (m) =>
            m.role === "assistant" &&
            m.replyTurnId === turn &&
            m.text.trim() &&
            !m.compaction,
        )
      )
        return {
          category: "completed",
          item: { id, thread, kind: "unread", ref: String(e.seq) },
        };
    }
  }
}
export function currentItem(
  s: Signal,
  c: ConversationUiState,
  live: Item[],
  now: number,
): Item | undefined {
  const { item } = s;
  if (
    c.sessionId !== item.id ||
    c.threadId !== item.thread ||
    c.historyReadOnly ||
    c.selectionBlocked
  )
    return;
  switch (item.kind) {
    case "input":
    case "approval":
      return live.find(
        (i) =>
          i.id === item.id &&
          i.thread === item.thread &&
          i.turn === item.turn &&
          i.kind === item.kind &&
          i.ref === item.ref &&
          (i.expires === undefined || i.expires > now),
      );
    case "review":
    case "run": {
      const p = c.plans?.at(-1);
      if (!p || c.invalidPlan || p.revision.revisionId !== item.ref) return;
      if (item.kind === "review") return !p.review ? item : undefined;
      const f = c.facts?.at(-1);
      return f &&
        !f.stepId &&
        f.runId === s.runId &&
        f.revisionId === item.ref &&
        f.state === s.category
        ? item
        : undefined;
    }
    case "failure":
      return c.turnStatus === "failed" ? item : undefined;
    case "unread":
      return c.turnStatus === "completed" ? item : undefined;
  }
}
