import type { ApiResponseReceipt, Usage } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { Instance } from "../workbench/agent-projection.js";
import { sessionTotals, sumReceipts } from "./session-meter.js";

// Prefer the foreground answer. Never choose an arbitrary parallel worker
// based on update order, provider name or a pending model selection.
export function currentInstance(state: ConversationUiState, ready: boolean) {
  if (
    !ready ||
    state.historyReadOnly ||
    state.turnStatus === "interrupt_requested" ||
    state.turnStatus === "starting" ||
    state.turnStatus === "start_unknown"
  )
    return;
  const running =
    state.instances?.filter(
      (r) => !r.end && r.state === "running" && r.role !== "local",
    ) ?? [];
  if (state.turnId) {
    if (state.turnStatus !== "running") return;
    return running.find(
      (r) =>
        r.role === "main" &&
        r.turn === state.turnId &&
        r.key === state.meter?.main,
    );
  }
  const independent = running.filter(
    (r) => r.role === "delegated" || r.role === "reporter",
  );
  if (independent.length === 1) return independent[0];
}
function diff(value: number | undefined, previous: number | undefined) {
  if (value !== undefined && previous !== undefined && value >= previous)
    return value - previous;
}
export function currentUsage(
  usage: Usage,
  baseline?: Usage,
): Usage | undefined {
  if (!baseline) return usage;
  const total = diff(usage.total, baseline.total);
  if (total === undefined) return;
  const input = diff(usage.cumulativeInput, baseline.cumulativeInput);
  const cached = diff(
    usage.cumulativeCachedInput,
    baseline.cumulativeCachedInput,
  );
  const output = diff(usage.cumulativeOutput, baseline.cumulativeOutput);
  const reasoning = diff(
    usage.cumulativeReasoning,
    baseline.cumulativeReasoning,
  );
  return {
    ...usage,
    total,
    cumulativeInput: input,
    cumulativeOutput: output,
    cumulativeCachedInput:
      cached !== undefined && input !== undefined && cached <= input
        ? cached
        : undefined,
    cumulativeReasoning:
      reasoning !== undefined && output !== undefined && reasoning <= output
        ? reasoning
        : undefined,
  };
}
export function activeTotals(
  row?: Instance,
  baseline?: Usage,
  provisional?: ApiResponseReceipt,
) {
  if (!row) return;
  if (!row.api) {
    if (!row.thread || !row.usage) return;
    const usage = currentUsage(row.usage, baseline);
    if (usage) return sessionTotals({ native: new Map([[row.thread, usage]]) });
    return;
  }
  if (!row.connectionId) return;
  const receipts =
    row.apiReceipt?.responses ??
    [row.handoffTool?.firstResponse, provisional].filter(
      (r): r is ApiResponseReceipt => !!r,
    );
  if (!receipts.length) return;
  return sessionTotals({
    native: new Map(),
    api: sumReceipts(receipts),
    partial: receipts.some((r) => !r.usage),
  });
}
