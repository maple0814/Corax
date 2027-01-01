import {
  isProviderName,
  remoteAgent,
  type CliAgent,
  isModelSelection,
  isNativeModel,
  nativeKey,
  type CoraxEvent,
  type ReasoningLevel,
} from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { RecordedContext } from "./recorded-context.js";
import { unconfirmedAtRestart } from "../conversation/start-delivery.js";
import { recordedConnection } from "./api-projection.js";

export type RunRecipient = { firstSeq: number } & (
  | { source: "native"; model: string; effort?: ReasoningLevel }
  | {
      source: "api";
      model: string;
      connectionId: string;
      agent?: CliAgent;
      stationName?: string;
    }
  | { source: "compact" }
);

export type RecentRun = {
  status: "completed" | "interrupted" | "failed" | "unconfirmed";
  sequence: number;
  occurredAt: string;
  context?: RecordedContext;
  recipient?: RunRecipient;
  recovered?: boolean;
};

// Capture only the public request identity, never the whole instance or an
// inferred selection from a later turn, service reply or settings change.
export function startedRecipient(event: CoraxEvent): RunRecipient | undefined {
  const { payload: p, seq: firstSeq } = event;
  if (!event.threadId || event.itemId || p.status !== "running") return;
  if (p.source === "api" && p.nativeThread === undefined) {
    const connectionId = recordedConnection(p.main, p.model);
    if (connectionId && typeof p.model === "string")
      return {
        firstSeq,
        source: "api",
        model: p.model,
        connectionId,
        ...(typeof p.main === "string" &&
        remoteAgent(p.main) &&
        isProviderName(p.stationName)
          ? { agent: remoteAgent(p.main), stationName: p.stationName }
          : {}),
      };
    return;
  }
  if (p.source !== "native" || p.main !== "codex" || !nativeKey(p.nativeThread))
    return;
  if (p.nativeMode === "compact") return { firstSeq, source: "compact" };
  // In follow mode the model field may still name the catalogue default.
  if (p.nativeSelection !== undefined) {
    const selection = p.nativeSelection;
    if (isModelSelection(selection) && isNativeModel(selection.id))
      return {
        firstSeq,
        source: "native",
        model: selection.id,
        effort: selection.effort,
      };
  } else if (isNativeModel(p.model))
    return { firstSeq, source: "native", model: p.model };
}

export function recentRun(
  state: ConversationUiState,
  event: CoraxEvent,
): RecentRun {
  const recovered = event.type === "session.status";
  if (recovered && unconfirmedAtRestart(state, event))
    return {
      sequence: event.seq,
      occurredAt: event.occurredAt,
      context: state.activeContext,
      status: "unconfirmed",
    };
  const turn = recovered ? state.turnId : event.turnId;
  const owner =
    turn &&
    turn === state.turnId &&
    event.threadId === state.threadId &&
    (!recovered || !event.turnId)
      ? state.instances?.find(
          (row) => row.role === "main" && row.turn === turn && !row.end,
        )
      : undefined;
  return {
    sequence: event.seq,
    occurredAt: event.occurredAt,
    context: state.activeContext,
    recipient: owner?.recipient,
    recovered,
    status:
      event.type === "turn.completed"
        ? "completed"
        : event.type === "turn.failed"
          ? "failed"
          : "interrupted",
  };
}
