import {
  isContextAudit,
  isContextMemoryScopes,
  digestText,
  mainRef,
  type ContextAudit,
  type CoraxEvent,
  type MemoryScope,
} from "@corax/protocol";

// View model only. Never mutate or extend the v1 audit stored on the event.
export type RecordedContext = Pick<
  ContextAudit,
  "fragments" | "bytes" | "tokenEstimate" | "historyThroughSeq"
> & { memoryScopes?: MemoryScope[] };

export function recordedContext(
  payload: CoraxEvent["payload"],
): RecordedContext | undefined {
  const { context, memoryScopes } = payload;
  if (!isContextAudit(context)) return;
  return isContextMemoryScopes(memoryScopes, context)
    ? { ...context, memoryScopes }
    : context;
}

export function handoffReceipt(
  payload: CoraxEvent["payload"],
  context?: RecordedContext,
) {
  if (
    !context ||
    !digestText(payload.handoff) ||
    !mainRef(payload.main) ||
    payload.source !== (payload.main === "codex" ? "native" : "api") ||
    payload.throughSeq !== context.historyThroughSeq
  )
    return;
  return payload.handoff;
}
