import { isImplementation, isOpinion, type CoraxEvent } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";

export function projectDiagram(
  state: ConversationUiState,
  { type, payload }: CoraxEvent,
): ConversationUiState {
  const versions = state.implementations ?? [];
  if (
    type === "diagram.created" &&
    isImplementation(payload) &&
    payload.sessionId === state.sessionId
  ) {
    const implementations = [...versions, payload].slice(-32);
    // A matching ID is never an inheritance link, even when the new report
    // pushes the old one out of the window in this very event.
    const retained = new Set(implementations.map((v) => v.id));
    retained.delete(payload.id);
    return {
      ...state,
      implementations,
      opinions: state.opinions?.filter((o) => retained.has(o.id)),
    };
  }
  if (type !== "diagram.reviewed" || !isOpinion(payload)) return state;
  const matches = versions.filter((v) => v.id === payload.id);
  if (
    matches.length !== 1 ||
    matches[0].sessionId !== state.sessionId ||
    !matches[0].actions[payload.node]
  )
    return state;
  return {
    ...state,
    opinions: [
      ...(state.opinions ?? []).filter(
        (o) => o.id !== payload.id || o.node !== payload.node,
      ),
      payload,
    ].slice(-1024),
  };
}
