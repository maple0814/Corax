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
    !("origin" in event.payload)
  ) {
    next = {
      turnId: event.turnId,
      source: "native",
      usage: event.payload.usage,
      sampledAt: event.occurredAt,
    };
  }
  if (!next) return [...usages];
  return [
    ...usages.filter((usage) => usage.turnId !== next.turnId),
    next,
  ].slice(-usageLimit);
}
