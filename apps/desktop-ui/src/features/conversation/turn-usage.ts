import {
  isApiObservation,
  isObservation,
  type ApiResponseReceipt,
  type CoraxEvent,
  type Usage,
} from "@corax/protocol";

export type ConversationTurnUsage =
  | {
      turnId: string;
      source: "native";
      nativeThread?: string;
      usage: Usage;
      sampledAt: string;
    }
  | {
      turnId: string;
      source: "api";
      responses: readonly ApiResponseReceipt[];
      sampledAt: string;
    };

const usageLimit = 256;

export function projectTurnUsage(
  usages: readonly ConversationTurnUsage[],
  event: CoraxEvent,
  settledTurnIds: readonly string[] = [],
): ConversationTurnUsage[] {
  if (
    event.type !== "agent.observed" ||
    !event.turnId ||
    settledTurnIds.includes(event.turnId)
  )
    return [...usages];

  if (
    isObservation(event.payload) &&
    event.payload.kind === "compacted" &&
    !event.payload.origin &&
    event.payload.nativeTurn === event.turnId
  ) {
    const thread = event.payload.nativeThread;
    return usages.filter(
      (u) =>
        u.source !== "native" ||
        u.nativeThread !== thread ||
        u.turnId !== event.turnId,
    );
  }
  let next: ConversationTurnUsage | undefined;
  if (isApiObservation(event.payload)) {
    next = {
      turnId: event.turnId,
      source: "api",
      responses: event.payload.responses,
      sampledAt: event.occurredAt,
    };
  } else if (
    isObservation(event.payload) &&
    event.payload.kind === "usage" &&
    event.payload.nativeTurn === event.turnId &&
    !("origin" in event.payload)
  ) {
    next = {
      turnId: event.turnId,
      source: "native",
      nativeThread: event.payload.nativeThread,
      usage: event.payload.usage,
      sampledAt: event.occurredAt,
    };
  }
  if (!next) return [...usages];
  return [
    ...usages.filter((usage) => {
      if (next.source === "api")
        return !(usage.source === "api" && usage.turnId === next.turnId);
      return !(
        usage.source === "native" &&
        usage.turnId === next.turnId &&
        usage.nativeThread === next.nativeThread
      );
    }),
    next,
  ].slice(-usageLimit);
}
