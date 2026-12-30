import type {
  ApiResponseReceipt,
  ApiUsage,
  CoraxEvent,
  Usage,
} from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { Instance } from "../workbench/agent-projection.js";
import { sampleDelta, type Sampling } from "./meter-samples.js";

export type SessionMeter = {
  native: ReadonlyMap<string, Usage>;
  api?: ApiUsage;
  partial?: boolean;
  main?: string;
  sampling?: Sampling;
  baseline?: Usage;
  firstAnswerAt?: number;
};
function add(a: ApiUsage | undefined, b: ApiUsage): ApiUsage {
  if (!a) return b;
  return {
    total: a.total + b.total,
    input: a.input + b.input,
    output: a.output + b.output,
    cachedInput:
      a.cachedInput === undefined || b.cachedInput === undefined
        ? undefined
        : a.cachedInput + b.cachedInput,
    reasoning:
      a.reasoning === undefined || b.reasoning === undefined
        ? undefined
        : a.reasoning + b.reasoning,
  };
}
export function sumReceipts(receipts: readonly ApiResponseReceipt[]) {
  let result: ApiUsage | undefined;
  for (const receipt of receipts)
    if (receipt.usage) result = add(result, receipt.usage);
  return result;
}
function recordInstance(
  m: SessionMeter,
  row: Instance,
  old: Instance | undefined,
  event: CoraxEvent,
) {
  if (row.role === "local" || row.role === "child") return;
  const main = row.key === m.main;
  if (row.api) {
    const first = row.handoffTool?.firstResponse;
    if (row.role === "main" && !row.connectionId) {
      if (row.end) m.partial = true;
      return;
    }
    const receipts = row.apiReceipt?.responses ?? (first ? [first] : []);
    const counted =
      old?.apiReceipt?.responses.length ??
      (old?.handoffTool?.firstResponse ? 1 : 0);
    for (const r of receipts.slice(counted)) {
      if (r.usage) m.api = add(m.api, r.usage);
      else m.partial = true;
    }
    if (row.apiReceipt && main && !old?.apiReceipt) {
      // A final receipt replaces the provisional snapshot, never adds to it.
      const final = row.apiReceipt.responses.at(-1);
      const s = m.sampling;
      if (s)
        m.sampling =
          final?.model && final.model !== s.model
            ? undefined
            : { ...s, provisional: undefined };
    }
    if (row.end && !row.apiReceipt && (main || row.thread)) m.partial = true;
    return;
  }
  if (
    row.end &&
    !old?.end &&
    row.lastTotal === undefined &&
    !row.compacted &&
    row.thread &&
    row.recipient?.source !== "compact"
  )
    m.partial = true;
  if (row.observationSeq !== event.seq || !row.thread) return;
  if (row.compacted) {
    if (main) m.sampling = undefined;
    return;
  }
  if (!row.usage || row.usage === old?.usage) return;
  const previous = m.native.get(row.thread);
  if (
    (previous && previous.total > row.usage.total) ||
    (!previous && m.native.size >= 2048)
  ) {
    m.partial = true;
    if (main) m.sampling = undefined;
    return;
  }
  m.native = new Map(m.native).set(row.thread, row.usage);
}
export function projectMeter(
  state: ConversationUiState,
  next: ConversationUiState,
  event: CoraxEvent,
  live: boolean,
) {
  const { type, turnId } = event;
  const old = state.meter;
  const rows = next.instances ?? [];
  const main = turnId && `main:${turnId}`;
  if (type === "message.delta") {
    if (!live) return old?.sampling ? { ...old, sampling: undefined } : old;
    if (
      !old ||
      old.main !== main ||
      state.turnId !== turnId ||
      state.turnStatus !== "running" ||
      next.instances === state.instances
    )
      return old;
    const owner = rows.find((r) => r.key === main);
    if (!owner) return old;
    const sampling = sampleDelta(old.sampling, owner, event);
    return sampling === old.sampling
      ? old
      : {
          ...old,
          sampling,
          firstAnswerAt: old.firstAnswerAt ?? Date.parse(event.occurredAt),
        };
  }
  if (!old && !rows.length) return;
  const meter: SessionMeter = old ? { ...old } : { native: new Map() };
  if (
    type === "turn.started" &&
    main &&
    rows.some((r) => r.key === main && r.firstSeq === event.seq)
  ) {
    const owner = rows.find((r) => r.key === main);
    meter.baseline = owner?.thread ? meter.native.get(owner.thread) : undefined;
    meter.firstAnswerAt = undefined;
    meter.main = main;
    meter.sampling = undefined;
  }
  if (
    type === "turn.starting" ||
    type === "runner.error" ||
    type === "runner.exited" ||
    type === "session.status" ||
    (main === meter.main &&
      [
        "turn.interrupt_requested",
        "turn.interrupted",
        "turn.failed",
        "turn.completed",
        "item.started",
        "item.completed",
        "approval.requested",
        "user_input.requested",
      ].includes(type))
  )
    meter.sampling = undefined;
  if (next.instances !== state.instances) {
    const prior = new Map(state.instances?.map((row) => [row.key, row]));
    for (const row of rows) {
      const previous = prior.get(row.key);
      if (row !== previous) recordInstance(meter, row, previous, event);
    }
  }
  if (!live) meter.sampling = undefined;
  if (!next.turnId || next.turnStatus !== "running") {
    meter.main = undefined;
    meter.sampling = undefined;
    meter.baseline = undefined;
    meter.firstAnswerAt = undefined;
  }
  return meter;
}
export function sessionTotals(meter: SessionMeter) {
  let api = meter.api;
  const pending = meter.sampling?.provisional?.usage;
  if (pending) api = add(api, pending);
  let total = api?.total ?? 0,
    input = api?.input ?? 0,
    output = api?.output ?? 0,
    cached = api?.cachedInput ?? 0,
    reasoning = api?.reasoning ?? 0;
  let inputKnown = true,
    outputKnown = true,
    cacheKnown = !api || api.cachedInput !== undefined,
    reasoningKnown = !api || api.reasoning !== undefined;
  for (const u of meter.native.values()) {
    total += u.total;
    if (u.cumulativeInput === undefined) inputKnown = false;
    else input += u.cumulativeInput;
    if (u.cumulativeOutput === undefined) outputKnown = false;
    else output += u.cumulativeOutput;
    if (u.cumulativeCachedInput === undefined) cacheKnown = false;
    else cached += u.cumulativeCachedInput;
    if (u.cumulativeReasoning === undefined) reasoningKnown = false;
    else reasoning += u.cumulativeReasoning;
  }
  const valid = !!(api || meter.native.size) && Number.isSafeInteger(total);
  const cache =
    valid &&
    inputKnown &&
    cacheKnown &&
    !meter.partial &&
    Number.isSafeInteger(cached) &&
    Number.isSafeInteger(input);
  return {
    total: valid ? total : undefined,
    partial: meter.partial || !Number.isSafeInteger(total),
    input:
      valid && inputKnown && Number.isSafeInteger(input) ? input : undefined,
    output:
      valid && outputKnown && Number.isSafeInteger(output) ? output : undefined,
    reasoning:
      valid && reasoningKnown && Number.isSafeInteger(reasoning)
        ? reasoning
        : undefined,
    cachedInput: cache ? cached : undefined,
    uncachedInput: cache ? input - cached : undefined,
  };
}
