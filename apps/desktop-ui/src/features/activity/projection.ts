import {
  isActivityItem,
  MAX_ACTIVITY_OUTPUT_BYTES,
  type CoraxEvent,
} from "@corax/protocol";
import type {
  ConversationActivity,
  ConversationUiState,
} from "../../app/conversation-state.js";

const limit = 64;

export function prependActivity(
  activities: ConversationActivity[],
  entry: ConversationActivity,
): ConversationActivity[] {
  const result = [entry, ...activities];
  if (result.length > limit) {
    // Prefer evicting generic notices over execution details, including just-finished items.
    let index = result.length - 1;
    for (let i = index; i >= 0; i--) {
      const label = result[i]?.label;
      if (
        label === "codexNotification" ||
        label === "itemStarted" ||
        label === "itemCompleted"
      ) {
        index = i;
        break;
      }
    }
    while (
      index > 0 &&
      result[index]?.execution?.tool.status === "running" &&
      result[index]?.detail === "working"
    )
      index--;
    result.splice(index, 1);
  }
  return result;
}

const statuses = {
  running: "working",
  completed: "activityCompleted",
  failed: "activityFailed",
  declined: "activityDeclined",
} as const;

export function projectActivity(
  state: ConversationUiState,
  event: CoraxEvent,
): ConversationActivity[] {
  const { activities } = state;
  const { payload, turnId, itemId, occurredAt } = event;
  if (
    !turnId ||
    turnId !== state.turnId ||
    !itemId ||
    state.threadId !== event.threadId ||
    !isActivityItem(payload)
  )
    return activities;
  if (payload.kind === "diagnostic")
    return prependActivity(activities, {
      id: event.eventId,
      label: "activityLimit",
      occurredAt,
    });
  const previous = activities.find(
    ({ execution }) =>
      execution?.turnId === turnId && execution.itemId === itemId,
  );
  const execution = previous?.execution;
  if (payload.kind === "output") {
    if (
      !previous ||
      !execution ||
      execution.tool.kind !== "command" ||
      execution.truncated
    )
      return activities;
    const next = execution.output + payload.delta;
    const over =
      new TextEncoder().encode(next).byteLength > MAX_ACTIVITY_OUTPUT_BYTES;
    return activities.map((entry) =>
      entry === previous
        ? {
            ...entry,
            execution: {
              ...execution,
              output: over ? execution.output : next,
              truncated: over || payload.truncated,
            },
          }
        : entry,
    );
  }
  if (
    execution &&
    (execution.tool.kind !== payload.kind ||
      (execution.tool.kind === "command" &&
        payload.kind === "command" &&
        execution.tool.command !== payload.command) ||
      execution.tool.status !== "running")
  )
    return activities;
  const entry: ConversationActivity = {
    id: previous?.id ?? event.eventId,
    occurredAt: previous?.occurredAt ?? occurredAt,
    label: payload.kind === "command" ? "approvalCommandText" : "activityFiles",
    detail: statuses[payload.status],
    execution: {
      turnId,
      itemId,
      tool: payload,
      output: execution?.output ?? "",
      truncated: execution?.truncated ?? false,
    },
  };
  return previous
    ? activities.map((candidate) =>
        candidate === previous ? entry : candidate,
      )
    : prependActivity(activities, entry);
}

export function closeUnconfirmed(
  activities: ConversationActivity[],
): ConversationActivity[] {
  return activities.map((entry) =>
    entry.execution?.tool.status === "running"
      ? { ...entry, detail: "turnStateUnknown" }
      : entry,
  );
}
