import type { ConversationTurnUsage } from "./turn-usage.js";

export type ConversationTokenTotals = {
  total?: number;
  input?: number;
  output?: number;
  cachedInput?: number;
  uncachedInput?: number;
};

export function conversationTokenTotals(
  usages: readonly ConversationTurnUsage[],
): ConversationTokenTotals {
  const latestNative = new Map<
    string,
    Extract<ConversationTurnUsage, { source: "native" }>
  >();
  const apiUsages: Extract<ConversationTurnUsage, { source: "api" }>[] = [];

  for (const usage of usages) {
    if (usage.source === "api") {
      apiUsages.push(usage);
      continue;
    }
    const key = usage.nativeThread ?? usage.turnId;
    const previous = latestNative.get(key);
    if (
      !previous ||
      Date.parse(usage.sampledAt) >= Date.parse(previous.sampledAt)
    )
      latestNative.set(key, usage);
  }

  let total = 0;
  let totalComplete = true;
  let input = 0;
  let inputComplete = true;
  let output = 0;
  let outputComplete = true;
  let cachedInput = 0;
  let cachedInputComplete = true;
  let foundUsage = false;

  for (const usage of latestNative.values()) {
    foundUsage = true;
    total += usage.usage.total;
    if (usage.usage.cumulativeInput === undefined) inputComplete = false;
    else input += usage.usage.cumulativeInput;
    if (usage.usage.cumulativeOutput === undefined) outputComplete = false;
    else output += usage.usage.cumulativeOutput;
    if (usage.usage.cumulativeCachedInput === undefined)
      cachedInputComplete = false;
    else cachedInput += usage.usage.cumulativeCachedInput;
  }

  for (const usage of apiUsages) {
    for (const response of usage.responses) {
      if (!response.usage) {
        totalComplete = false;
        inputComplete = false;
        outputComplete = false;
        cachedInputComplete = false;
        continue;
      }
      foundUsage = true;
      total += response.usage.total;
      input += response.usage.input;
      output += response.usage.output;
      if (response.usage.cachedInput === undefined) cachedInputComplete = false;
      else cachedInput += response.usage.cachedInput;
    }
  }

  const completeInput = foundUsage && inputComplete ? input : undefined;
  const completeCachedInput =
    foundUsage && inputComplete && cachedInputComplete
      ? cachedInput
      : undefined;

  return {
    ...(foundUsage && totalComplete ? { total } : {}),
    ...(completeInput === undefined ? {} : { input: completeInput }),
    ...(foundUsage && outputComplete ? { output } : {}),
    ...(completeCachedInput === undefined
      ? {}
      : {
          cachedInput: completeCachedInput,
          uncachedInput: Math.max(0, completeInput! - completeCachedInput),
        }),
  };
}

export function activeToolDurationMilliseconds(
  activities: readonly {
    execution?: {
      startedAt?: string;
      tool: { status: string };
    };
  }[],
  now: number,
) {
  return activities.reduce((duration, activity) => {
    const execution = activity.execution;
    if (
      !execution ||
      execution.tool.status !== "running" ||
      !execution.startedAt
    )
      return duration;
    const startedAt = Date.parse(execution.startedAt);
    if (!Number.isFinite(startedAt) || now < startedAt) return duration;
    return duration + now - startedAt;
  }, 0);
}
