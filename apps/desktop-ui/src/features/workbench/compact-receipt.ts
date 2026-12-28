import type { CoraxEvent } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";

// An imported or quoted command has no receipt. Only attach progress to the
// exact message that was bound to a native compaction turn by this Runner.
export function compactReceipt(state: ConversationUiState, event: CoraxEvent) {
  const messages = state.messages;
  const last = messages.at(-1);
  if (!last || last.imported || last.role !== "user") return messages;
  const { type, payload, turnId } = event;
  if (
    type === "turn.started" &&
    payload.nativeMode === "compact" &&
    turnId &&
    payload.messageId === last.id &&
    payload.source === "native"
  ) {
    return [
      ...messages.slice(0, -1),
      {
        ...last,
        compaction: { turn: turnId, label: "compactRunning" as const },
      },
    ];
  }
  if (
    last.compaction?.label !== "compactRunning" ||
    last.compaction.turn !== state.turnId
  )
    return messages;
  const ended =
    type === "session.status" &&
    ["failed", "interrupted", "closed"].includes(String(payload.status));
  if (
    !ended &&
    (turnId !== state.turnId ||
      !["turn.completed", "turn.failed", "turn.interrupted"].includes(type))
  )
    return messages;
  const label =
    type === "turn.completed" && payload.nativeMode === "compact"
      ? ("compactDone" as const)
      : type === "turn.interrupted"
        ? ("turnStopped" as const)
        : ("compactUnknown" as const);
  return [
    ...messages.slice(0, -1),
    { ...last, compaction: { ...last.compaction, label } },
  ];
}
