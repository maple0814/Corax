import { useLayoutEffect, useState } from "react";
import type { ConversationUiState } from "../../app/conversation-state.js";

type Binding = Pick<
  ConversationUiState,
  "sessionId" | "threadId" | "rebuiltAt" | "lastCloseEvent"
>;

export function draftScope(
  workspace: string | undefined,
  instance: string | undefined,
  binding: Binding,
) {
  return JSON.stringify([
    workspace,
    instance,
    binding.sessionId,
    binding.threadId,
    binding.rebuiltAt,
    binding.lastCloseEvent,
  ]);
}

// A choice is discarded when leaving its scope, even on an A → B → A trip.
// A first send may explicitly bind it to the acknowledged new conversation.
export function useDraftChoice<T>(scope: string) {
  const [choice, setChoice] = useState<{ scope: string; value: T }>();
  useLayoutEffect(() => {
    setChoice((prev) => (prev?.scope === scope ? prev : undefined));
  }, [scope]);
  return {
    value: choice?.scope === scope ? choice.value : undefined,
    choose: (value?: T, target = scope) =>
      setChoice(value === undefined ? undefined : { scope: target, value }),
    clear: (value: T) =>
      setChoice((prev) => (prev?.value === value ? undefined : prev)),
  };
}
