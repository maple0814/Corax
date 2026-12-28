import type { CoraxEvent } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";

// Only a newly projected instance can request attention. Never derive this
// signal from assistant text, raw protocol status or the current list on mount.
export function withMonitorNotice(
  before: ConversationUiState,
  next: ConversationUiState,
  event: CoraxEvent,
): ConversationUiState {
  if (
    before.instances === next.instances ||
    next.historyReadOnly ||
    event.sessionId !== before.sessionId ||
    !next.instances?.length
  )
    return next;
  const added = next.instances.at(-1)!;
  if (
    event.type === "run.fact" &&
    added.fact?.state === "started" &&
    added.fact.runId === event.payload.runId &&
    event.payload.state === "started" &&
    next.plans?.some(
      (p) =>
        p.revision.sessionId === event.sessionId &&
        p.revision.hash === added.fact?.hash &&
        p.revision.revisionId === added.fact.revisionId &&
        p.review?.decision === "approved",
    ) &&
    !before.facts?.some((f) => f.runId === added.fact?.runId)
  )
    return { ...next, monitorNotice: { eventId: event.eventId, kind: "run" } };
  if (event.type === "agent.observed") {
    const child = next.instances.find(
      (x) =>
        x.role === "child" &&
        x.firstSeq === event.seq &&
        x.nativeReceipt?.start === event.seq &&
        x.state === "running",
    );
    if (
      child &&
      !before.instances?.some(
        (x) => x.role === "child" && x.root === child.root,
      )
    )
      return {
        ...next,
        monitorNotice: {
          eventId: event.eventId,
          kind: "child",
          instanceKey: child.key,
        },
      };
  }
  return next;
}
