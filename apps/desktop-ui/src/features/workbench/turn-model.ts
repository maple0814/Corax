import {
  isModelSelection,
  isNativeModel,
  nativeKey,
  type CoraxEvent,
  type ModelSelection,
} from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";

export type NativeReceipt = {
  start: number;
  end?: number;
  plan?: boolean;
  compact?: true;
  selection?: ModelSelection;
};

function selection(value: unknown) {
  if (!isModelSelection(value) || !isNativeModel(value.id)) return;
  // The speed override belongs to the recorded turn, even during offline replay.
  return { id: value.id, ...(value.effort ? { effort: value.effort } : {}) };
}

// Only the first accepted start owns the main instance. A model label in
// usage or a later duplicate start is not a receipt for a model choice.
export function nativeStartReceipt(
  state: ConversationUiState,
  event: CoraxEvent,
): NativeReceipt | undefined {
  const p = event.payload;
  if (p.source !== "native" || !nativeKey(p.nativeThread)) return;
  const model =
    state.continuation === "local" &&
    event.sessionId === state.sessionId &&
    event.threadId &&
    event.threadId === state.threadId &&
    p.status === "running" &&
    p.main === "codex" &&
    p.nativeMode !== "compact" &&
    p.handoff === undefined &&
    (!state.main || state.main === "codex")
      ? selection(p.nativeSelection)
      : undefined;
  return {
    start: event.seq,
    plan: p.nativeMode === "plan",
    ...(p.nativeMode === "compact" ? { compact: true } : {}),
    ...(model ? { selection: model } : {}),
  };
}

export function settledModel(state: ConversationUiState, event: CoraxEvent) {
  if (event.type !== "session.status")
    return (
      selection(event.payload.nativeSelection) ?? state.lastNativeSelection
    );

  // Runner recovery has no turn ID. Inspect the instance before projecting
  // its unknown outcome; never invent a native completion or a live binding.
  const active =
    state.continuation === "local" &&
    state.turnId &&
    event.threadId === state.threadId &&
    !event.turnId
      ? state.instances?.find(
          (row) => row.role === "main" && row.turn === state.turnId && !row.end,
        )
      : undefined;
  return active?.nativeReceipt?.selection ?? state.lastNativeSelection;
}
