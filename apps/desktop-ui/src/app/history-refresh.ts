import type { CoraxEvent } from "@corax/protocol";
import type { TranslationKey } from "../i18n/index.js";

export function isSessionHistoryRefreshEvent(event: CoraxEvent): boolean {
  switch (event.type) {
    case "session.started":
    case "session.status":
    case "message.created":
    case "turn.starting":
    case "turn.started":
    case "turn.interrupt_requested":
    case "turn.completed":
    case "turn.failed":
    case "turn.interrupted":
      return true;
    default:
      return false;
  }
}

export async function refreshHistoryForLiveEvent(
  event: CoraxEvent,
  historical: boolean,
  refreshSessions: () => Promise<unknown>,
  connectionGuard: () => boolean,
  onFailure: (key: TranslationKey) => void,
): Promise<boolean> {
  if (historical || !isSessionHistoryRefreshEvent(event)) return false;
  try {
    await refreshSessions();
    return true;
  } catch {
    if (connectionGuard()) onFailure("historyUnavailable");
    return false;
  }
}
