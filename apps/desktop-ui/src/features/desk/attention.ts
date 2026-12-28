import type { SessionRow } from "../../app/session-labels.js";
import type { ConversationUiState } from "../../app/conversation-state.js";

// Only the selected, bound conversation has detail beyond the list summary.
export function attention(
  row: SessionRow,
  c: ConversationUiState,
):
  | "deskUnknown"
  | "deskAttention"
  | "deskReviewDue"
  | "sessionRunning"
  | undefined {
  if (c.sessionId === row.id && c.threadId === row.threadId) {
    const pending = c.approvals.filter(
      (a) => c.turnId && a.turnId === c.turnId && a.status === "requested",
    );
    if (
      c.turnStatus === "start_unknown" ||
      pending.some((a) => a.responseState === "unknown")
    )
      return "deskUnknown";
    if (pending.length) return "deskAttention";
    const latest = c.plans?.at(-1);
    if (
      latest &&
      !latest.review &&
      !c.invalidPlan &&
      latest.revision.sessionId === row.id
    )
      return "deskReviewDue";
    if (
      c.activeRun ||
      c.turnStatus === "running" ||
      c.turnStatus === "starting" ||
      c.turnStatus === "interrupt_requested"
    )
      return "sessionRunning";
  }
  if (row.status === "start_unknown") return "deskUnknown";
  if (
    row.status === "starting" ||
    row.status === "running" ||
    row.status === "interrupt_requested"
  )
    return "sessionRunning";
}
const collapsedLimit = 5;

export function visibleSessions<
  T extends { session: SessionRow; attention?: string },
>(rows: T[], current: string | undefined, expanded: boolean) {
  const hasOverflow = rows.length > collapsedLimit;
  if (expanded || !hasOverflow)
    return {
      visibleRows: rows,
      hiddenActivity: 0,
      hiddenCurrent: false,
      hasOverflow,
    };
  // Rows already follow the workspace's history cursor order. A local open
  // changes the selection, not the conversation's last update.
  let hiddenCurrent = false;
  let hiddenActivity = 0;
  for (let i = collapsedLimit; i < rows.length; i++) {
    const row = rows[i];
    if (row.session.id === current) hiddenCurrent = true;
    if (row.attention) hiddenActivity++;
  }
  return {
    visibleRows: rows.slice(0, collapsedLimit),
    hiddenCurrent,
    hiddenActivity,
    hasOverflow,
  };
}
