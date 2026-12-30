import type {
  ConversationMessage,
  ConversationTurnTiming,
  ConversationUiState,
} from "../../app/conversation-state.js";
import { transcriptKey } from "./imported-messages.js";
import { currentUsage } from "./active-meter.js";
import { sessionTotals, sumReceipts } from "./session-meter.js";
import type { ConversationTurnUsage } from "./turn-usage.js";

export type AnswerSummary = {
  text: string;
  timing?: ConversationTurnTiming;
  totals?: ReturnType<typeof sessionTotals>;
};

// Receipts for the same API turn are snapshots, not additive observations.
// For native turns only the immediately preceding reading on this thread is a baseline.
function usageSummaries(
  timings: readonly ConversationTurnTiming[],
  usages: readonly ConversationTurnUsage[],
) {
  const results = new Map<string, AnswerSummary["totals"]>();
  const byTurn = new Map<string, ConversationTurnUsage | null>();
  for (const item of usages) {
    const seen = byTurn.get(item.turnId);
    byTurn.set(
      item.turnId,
      seen === null ||
        (seen &&
          (seen.source !== item.source ||
            (seen.source === "native" &&
              item.source === "native" &&
              seen.nativeThread !== item.nativeThread)))
        ? null
        : item,
    );
  }
  const previous = new Map<string, import("@corax/protocol").Usage>();
  for (const timing of timings) {
    const item = byTurn.get(timing.turnId);
    const thread = timing.nativeThread;
    if (
      !item ||
      (thread && (item.source !== "native" || item.nativeThread !== thread))
    ) {
      if (thread) previous.delete(thread);
      continue;
    }
    if (item.source === "api") {
      results.set(
        timing.turnId,
        sessionTotals({
          native: new Map(),
          api: sumReceipts(item.responses),
          partial: item.responses.some((r) => !r.usage),
        }),
      );
    } else if (item.nativeThread) {
      const id = item.nativeThread;
      const baseline = previous.get(id);
      previous.set(id, item.usage);
      if (!baseline) continue;
      const usage = currentUsage(item.usage, baseline);
      if (usage)
        results.set(
          timing.turnId,
          sessionTotals({ native: new Map([[id, usage]]) }),
        );
    }
  }
  return results;
}

export function answerSummaries(
  state: Pick<
    ConversationUiState,
    "messages" | "turnTimings" | "turnUsages" | "transcriptBeforeSeq"
  >,
) {
  const summaries = new Map<string, AnswerSummary>();
  const requests = new Map<string, string>();
  const groups = new Map<string, ConversationMessage[]>();
  const totals = usageSummaries(state.turnTimings, state.turnUsages);
  const timings = new Map(state.turnTimings.map((t) => [t.turnId, t]));
  const withoutAnswer = new Map(
    state.turnTimings
      .filter((t) => t.outcome)
      .map((t) => [
        t.turnId,
        { text: "", timing: t, totals: totals.get(t.turnId) },
      ]),
  );
  for (const message of state.messages) {
    if (message.role === "system") continue;
    if (
      message.role === "user" &&
      !message.imported &&
      !message.delivery &&
      message.text
    )
      requests.set(message.id, message.text);
    if (message.role === "user" || message.imported || !message.replyTurnId) {
      if (
        (message.role === "user" || message.imported) &&
        !message.streaming &&
        message.text &&
        message.incomplete !== "replyUnconfirmed"
      )
        summaries.set(transcriptKey(message), { text: message.text });
      continue;
    }
    const id = message.replyTurnId;
    const group = groups.get(id) ?? [];
    group.push(message);
    groups.set(id, group);
  }
  for (const [id, group] of groups) {
    const timing = timings.get(id);
    const last = group.at(-1)!;
    if (
      !timing?.outcome ||
      group.some(
        (m) => m.streaming || m.delivery || m.incomplete === "replyUnconfirmed",
      )
    )
      continue;
    if (
      state.transcriptBeforeSeq &&
      group[0] === state.messages[0] &&
      timing.firstSeq < state.transcriptBeforeSeq
    )
      continue;
    const text = group
      .map((m) => m.text)
      .filter(Boolean)
      .join("\n\n");
    if (!text) continue;
    summaries.set(transcriptKey(last), {
      text,
      timing,
      totals: totals.get(id),
    });
    withoutAnswer.delete(id);
  }
  return { summaries, withoutAnswer, requests };
}
