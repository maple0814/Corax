import type {
  ConversationActivity,
  ConversationProgress,
  ConversationTurnTiming,
  ConversationUiState,
} from "../../app/conversation-state.js";
import type { TranslationKey } from "../../i18n/index.js";
import { approvalLabel } from "../workbench/approval-projection.js";
import type { ConversationTimelineDetailRow } from "./timeline.js";

type Execution = NonNullable<ConversationActivity["execution"]>;
type TurnState = Pick<
  ConversationUiState,
  "turnId" | "turnStatus" | "approvals" | "userInputs" | "messages"
>;

export type TurnLiveActivity =
  | { kind: "thinking" | "answer" | "stopping" }
  | { kind: "input"; label: "userInputRequired" | "userInputSending" }
  | { kind: "approval"; label: TranslationKey }
  | { kind: "progress"; progress: ConversationProgress }
  | {
      kind: "tool";
      tool: Execution["tool"];
      unknown: boolean;
      running: number;
    };

export function turnLiveActivity(
  timing: ConversationTurnTiming,
  details: readonly ConversationTimelineDetailRow[],
  state: TurnState,
): TurnLiveActivity | undefined {
  const { turnId } = timing;
  if (
    timing.outcome ||
    timing.terminalSeq !== undefined ||
    state.turnId !== turnId
  )
    return;
  if (state.turnStatus === "interrupt_requested") return { kind: "stopping" };
  if (state.turnStatus !== "running") return;

  const approval = state.approvals.find(
    (item) => item.turnId === turnId && item.status === "requested",
  );
  if (approval) return { kind: "approval", label: approvalLabel(approval) };
  const input = state.userInputs.find(
    (item) =>
      item.turnId === turnId &&
      (item.status === "pending" ||
        (item.status === "answered" && item.delivery === "pending")),
  );
  if (input)
    return {
      kind: "input",
      label:
        input.status === "pending" ? "userInputRequired" : "userInputSending",
    };

  // The timeline is ordered by start, but an older item may update last.
  let progress: ConversationProgress | undefined;
  let running = 0;
  let current: Execution | undefined;
  let latest: Execution | undefined;
  let unknown = false;
  for (const row of details) {
    if (row.kind === "progress") {
      if (
        row.progress.turnId === turnId &&
        row.progress.lastSeq > (progress?.lastSeq ?? -1) &&
        row.progress.text.trim()
      )
        progress = row.progress;
      continue;
    }
    for (const { execution, detail } of row.activities) {
      if (!execution || execution.turnId !== turnId) continue;
      if (!latest || execution.statusSeq > latest.statusSeq) {
        latest = execution;
        unknown = detail === "turnStateUnknown";
      }
      if (execution.tool.status !== "running" || detail === "turnStateUnknown")
        continue;
      running++;
      if (!current || execution.statusSeq > current.statusSeq)
        current = execution;
    }
  }
  if (current)
    return { kind: "tool", tool: current.tool, running, unknown: false };

  // A reply can suppress a stale hint, but its text is never progress.
  const lastWork = Math.max(latest?.statusSeq ?? -1, progress?.lastSeq ?? -1);
  if (
    state.messages.some(
      (message) =>
        message.role === "assistant" &&
        message.replyTurnId === turnId &&
        message.streaming &&
        !message.incomplete &&
        !message.imported &&
        (message.lastSeq ?? message.firstSeq ?? Infinity) > lastWork &&
        message.text.trim(),
    )
  )
    return { kind: "answer" };
  if (progress && progress.lastSeq === lastWork)
    return { kind: "progress", progress };
  if (latest) return { kind: "tool", tool: latest.tool, running, unknown };
  return { kind: "thinking" };
}
