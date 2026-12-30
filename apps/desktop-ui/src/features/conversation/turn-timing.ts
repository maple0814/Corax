import type { ConversationTurnTiming } from "../../app/conversation-state.js";
import type { Language } from "../../i18n/index.js";

const turnTimingLimit = 256;

export function recordTurnStart(
  timings: readonly ConversationTurnTiming[],
  turnId: string,
  firstSeq: number,
  startedAt: string,
  nativeThread?: string,
  retryMessageId?: string,
  requestMessageId?: string,
): ConversationTurnTiming[] {
  if (timings.some((timing) => timing.turnId === turnId)) return [...timings];
  return [
    ...timings,
    {
      turnId,
      firstSeq,
      startedAt,
      ...(requestMessageId ? { requestMessageId } : {}),
      ...(retryMessageId ? { retryMessageId } : {}),
      ...(nativeThread ? { nativeThread } : {}),
    },
  ].slice(-turnTimingLimit);
}

export function recordTurnTerminal(
  timings: readonly ConversationTurnTiming[],
  turnId: string | undefined,
  terminalSeq: number,
  endedAt: string,
  outcome: NonNullable<ConversationTurnTiming["outcome"]>,
  detail?: Pick<ConversationTurnTiming, "failure" | "retry">,
): ConversationTurnTiming[] {
  if (!turnId) return [...timings];
  return timings.map((timing) =>
    timing.turnId === turnId && timing.terminalSeq === undefined
      ? { ...timing, terminalSeq, endedAt, outcome, ...detail }
      : timing,
  );
}

export function terminalTurnMilliseconds(
  timings: readonly ConversationTurnTiming[],
  turnId: string | undefined,
  endedAt: string,
): number {
  if (!turnId) return 0;
  const timing = timings.find((entry) => entry.turnId === turnId);
  if (!timing || timing.endedAt) return 0;
  const start = Date.parse(timing.startedAt);
  const end = Date.parse(endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return end - start;
}

export function firstVisibleResponseMilliseconds(
  timings: readonly ConversationTurnTiming[],
  turnId: string | undefined,
  occurredAt: string,
): number | undefined {
  if (!turnId) return;
  const timing = timings.find((entry) => entry.turnId === turnId);
  if (!timing) return;
  const start = Date.parse(timing.startedAt);
  const firstVisible = Date.parse(occurredAt);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(firstVisible) ||
    firstVisible < start
  )
    return;
  return firstVisible - start;
}

export function turnDurationMilliseconds(
  timing: ConversationTurnTiming,
  now = Date.now(),
  active = false,
): number | undefined {
  if (!timing.endedAt && !active) return;
  const start = Date.parse(timing.startedAt);
  const end = timing.endedAt ? Date.parse(timing.endedAt) : now;
  if (!Number.isFinite(start) || !Number.isFinite(end)) return;
  if (timing.endedAt && end < start) return;
  return Math.max(0, end - start);
}

export function formatTurnDuration(
  milliseconds: number,
  language: Language,
): string {
  const totalSeconds = Math.floor(Math.max(0, milliseconds) / 1_000);
  const hours = Math.floor(totalSeconds / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  if (language === "zh-CN") {
    if (hours) return `${hours} 小时 ${minutes} 分 ${seconds} 秒`;
    if (minutes) return `${minutes} 分 ${seconds} 秒`;
    return `${seconds} 秒`;
  }
  const parts = [
    ...(hours ? [`${hours} ${hours === 1 ? "hour" : "hours"}`] : []),
    ...(minutes ? [`${minutes} ${minutes === 1 ? "minute" : "minutes"}`] : []),
    `${seconds} ${seconds === 1 ? "second" : "seconds"}`,
  ];
  return parts.join(" ");
}
