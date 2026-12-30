import type {
  ConversationActivity,
  ConversationMessage,
  ConversationProgress,
  ConversationTurnTiming,
} from "../../app/conversation-state.js";

export type ConversationActivityGroupRow = {
  kind: "activityGroup";
  key: string;
  turnId: string;
  activities: ConversationActivity[];
};

export type ConversationProgressRow = {
  kind: "progress";
  key: string;
  progress: ConversationProgress;
};

export type ConversationTimelineDetailRow =
  ConversationActivityGroupRow | ConversationProgressRow;

export type ConversationTimelineRow =
  | {
      kind: "message";
      key: string;
      message: ConversationMessage;
      seq: number;
    }
  | (ConversationTimelineDetailRow & { seq: number })
  | {
      kind: "turnWork";
      key: string;
      timing: ConversationTurnTiming;
      details: ConversationTimelineDetailRow[];
      seq: number;
    };

type OrderedTimelineRow =
  | {
      kind: "message";
      key: string;
      message: ConversationMessage;
      seq: number;
    }
  | (ConversationTimelineDetailRow & { seq: number });

export function conversationTimeline(
  messages: readonly ConversationMessage[],
  activities: readonly ConversationActivity[],
  progress: readonly ConversationProgress[] = [],
  turnTimings: readonly ConversationTurnTiming[] = [],
  hideTerminalWork = false,
  messagesOnly = false,
): ConversationTimelineRow[] {
  const activityRows = activities
    .filter((activity) => activity.execution)
    .map((activity) => ({
      kind: "activity" as const,
      key: `activity:${activity.id}`,
      activity,
      seq: activity.execution!.firstSeq,
      order: 0,
    }));
  const progressRows = progress.map((entry) => ({
    kind: "progress" as const,
    key: `progress:${entry.id}`,
    progress: entry,
    seq: entry.firstSeq,
    order: 0.5,
  }));
  const lastWorkSeqByTurn = new Map<string, number>();
  for (const row of activityRows) {
    const turnId = row.activity.execution?.turnId;
    if (turnId)
      lastWorkSeqByTurn.set(
        turnId,
        Math.max(lastWorkSeqByTurn.get(turnId) ?? 0, row.seq),
      );
  }
  for (const row of progressRows) {
    lastWorkSeqByTurn.set(
      row.progress.turnId,
      Math.max(
        lastWorkSeqByTurn.get(row.progress.turnId) ?? 0,
        row.progress.lastSeq,
      ),
    );
  }
  const retryIds = new Set(
    turnTimings.flatMap((t) => (t.retryMessageId ? [t.retryMessageId] : [])),
  );
  const messageRows = messages
    .filter((m) => m.imported || m.role !== "user" || !retryIds.has(m.id))
    .map((message, index) => ({
      kind: "message" as const,
      key: message.id,
      message,
      seq:
        message.firstSeq ??
        (message.role === "assistant" && message.replyTurnId
          ? (lastWorkSeqByTurn.get(message.replyTurnId) ??
              Number.MAX_SAFE_INTEGER) + 0.5
          : -1 + index / Math.max(1, messages.length)),
      order: index + 1,
    }));
  const ordered = [...messageRows, ...activityRows, ...progressRows]
    .sort((a, b) => a.seq - b.seq || a.order - b.order)
    .map((row) => {
      if (row.kind === "message")
        return {
          kind: row.kind,
          key: row.key,
          message: row.message,
          seq: row.seq,
        } as const;
      if (row.kind === "activity")
        return {
          kind: row.kind,
          key: row.key,
          turnId: row.activity.execution!.turnId,
          activity: row.activity,
          seq: row.seq,
        } as const;
      return {
        kind: row.kind,
        key: row.key,
        progress: row.progress,
        seq: row.seq,
      } as const;
    });

  const rows: OrderedTimelineRow[] = [];
  for (const row of ordered) {
    if (row.kind !== "activity") {
      rows.push(row);
      continue;
    }
    const previous = rows.at(-1);
    if (previous?.kind === "activityGroup" && previous.turnId === row.turnId) {
      rows[rows.length - 1] = {
        ...previous,
        activities: [...previous.activities, row.activity],
      };
      continue;
    }
    rows.push({
      kind: "activityGroup",
      key: `activity-group:${row.turnId}:${row.activity.id}`,
      turnId: row.turnId,
      activities: [row.activity],
      seq: row.seq,
    });
  }

  const timingByTurn = new Map(
    turnTimings.map((timing) => [timing.turnId, timing]),
  );
  const detailsByTurn = new Map<string, ConversationTimelineDetailRow[]>();
  const visibleRows: ConversationTimelineRow[] = [];
  const collapsedTurns = new Set(
    hideTerminalWork
      ? turnTimings
          .filter(
            (timing) =>
              timing.outcome !== undefined || timing.terminalSeq !== undefined,
          )
          .map((timing) => timing.turnId)
      : [],
  );
  for (const row of rows) {
    if (row.kind === "message") {
      visibleRows.push(row);
      continue;
    }
    const turnId = row.kind === "progress" ? row.progress.turnId : row.turnId;
    if (collapsedTurns.has(turnId)) continue;
    const timing = timingByTurn.get(turnId);
    if (
      !timing ||
      row.seq < timing.firstSeq ||
      (timing.terminalSeq !== undefined && row.seq > timing.terminalSeq)
    ) {
      visibleRows.push(row);
      continue;
    }
    const detail: ConversationTimelineDetailRow =
      row.kind === "progress"
        ? { kind: row.kind, key: row.key, progress: row.progress }
        : {
            kind: row.kind,
            key: row.key,
            turnId: row.turnId,
            activities: row.activities,
          };
    detailsByTurn.set(turnId, [...(detailsByTurn.get(turnId) ?? []), detail]);
    visibleRows.push(row);
  }

  if (messagesOnly) return visibleRows;
  for (const timing of turnTimings) {
    // Preserve the clock, but don't insert unrelated previous pages' clocks.
    if (
      collapsedTurns.has(timing.turnId) &&
      timing.terminalSeq !== undefined &&
      timing.terminalSeq < (messageRows[0]?.seq ?? 0)
    )
      continue;
    visibleRows.push({
      kind: "turnWork",
      key: `turn-work:${timing.turnId}:${timing.firstSeq}`,
      timing,
      details: collapsedTurns.has(timing.turnId)
        ? []
        : (detailsByTurn.get(timing.turnId) ?? []),
      seq: timing.firstSeq,
    });
  }
  return visibleRows.sort(
    (a, b) =>
      a.seq - b.seq ||
      Number(a.kind !== "turnWork") - Number(b.kind !== "turnWork"),
  );
}
