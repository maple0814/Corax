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
): ConversationUiState {
  const { activities } = state;
  const { payload, turnId, itemId, occurredAt } = event;
  if (
    !turnId ||
    turnId !== state.turnId ||
    !itemId ||
    state.threadId !== event.threadId ||
    !isActivityItem(payload)
  )
    return state;
  if (payload.kind === "diagnostic")
    return observe(state, turnId, {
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
      return state;
    const next = execution.output + payload.delta;
    const over =
      new TextEncoder().encode(next).byteLength > MAX_ACTIVITY_OUTPUT_BYTES;
    return {
      ...state,
      activities: activities.map((entry) =>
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
      ),
    };
  }
  if (
    execution &&
    ((execution.tool.kind !== payload.kind &&
      !(
        execution.tool.kind === "mcp_tool" && payload.kind === "computer_use"
      )) ||
      (execution.tool.kind === "command" &&
        payload.kind === "command" &&
        execution.tool.command !== payload.command) ||
      execution.tool.status !== "running")
  )
    return state;
  const entry: ConversationActivity = {
    id: previous?.id ?? event.eventId,
    occurredAt: previous?.occurredAt ?? occurredAt,
    label:
      payload.kind === "command"
        ? "approvalCommandText"
        : payload.kind === "file"
          ? "activityFiles"
          : payload.kind === "computer_use"
            ? "computerUseActivity"
            : "agentToolActivity",
    detail: statuses[payload.status],
    execution: {
      turnId,
      itemId,
      firstSeq: execution?.firstSeq ?? event.seq,
      statusSeq: event.seq,
      ...(execution?.startedAt || payload.status === "running"
        ? { startedAt: execution?.startedAt ?? occurredAt }
        : {}),
      ...(execution?.startedAt && payload.status !== "running"
        ? { endedAt: occurredAt }
        : {}),
      tool: payload,
      output: execution?.output ?? "",
      truncated: execution?.truncated ?? false,
    },
  };
  if (!previous) return observe(state, turnId, entry);
  const toolDurationMilliseconds =
    execution?.tool.status === "running" &&
    payload.status !== "running" &&
    execution.startedAt
      ? elapsedMilliseconds(execution.startedAt, occurredAt)
      : 0;
  return {
    ...state,
    toolDurationMilliseconds:
      state.toolDurationMilliseconds + toolDurationMilliseconds,
    activities: activities.map((candidate) =>
      candidate === previous ? entry : candidate,
    ),
  };
}

function elapsedMilliseconds(startedAt: string, endedAt: string) {
  const start = Date.parse(startedAt);
  const end = Date.parse(endedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 0;
  return end - start;
}

// The bounded activity list is the owner of recorded command, file and output
// previews. Tool metrics derive their count from its item identities so native
// and API turns use the same source.
function observe(
  state: ConversationUiState,
  turnId: string,
  entry: ConversationActivity,
): ConversationUiState {
  const activities = prependActivity(state.activities, entry);
  const toolItemKey = entry.execution
    ? `${entry.execution.turnId}:${entry.execution.itemId}`
    : undefined;
  const hasRecordedTool =
    toolItemKey !== undefined &&
    state.recordedToolItemKeys.includes(toolItemKey);
  const instances = state.instances?.map((item) => {
    if (
      item.role !== "main" ||
      item.turn !== turnId ||
      !item.nativeReceipt ||
      item.end
    )
      return item;
    return entry.execution
      ? { ...item, observedTools: (item.observedTools ?? 0) + 1 }
      : { ...item, activityLimited: true };
  });
  return {
    ...state,
    activities,
    instances,
    ...(toolItemKey && !hasRecordedTool
      ? {
          toolCallCount: state.toolCallCount + 1,
          recordedToolItemKeys: [
            ...state.recordedToolItemKeys,
            toolItemKey,
          ].slice(-4_096),
        }
      : {}),
  };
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
