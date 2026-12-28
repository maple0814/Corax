import type { ConversationUiState } from "./conversation-state.js";

// Never serialize the conversation, the raw event object, or user-provided identifiers.
export function historySummary(state: ConversationUiState): string {
  return JSON.stringify(
    {
      schemaVersion: 1,
      readOnly: state.historyReadOnly,
      status: state.turnStatus,
      throughSequence: state.lastSequence,
      messages: {
        user: state.messages.filter((message) => message.role === "user")
          .length,
        assistant: state.messages.filter(
          (message) => message.role === "assistant",
        ).length,
      },
      recentRuns: state.runs
        .filter((run) => run.status !== "unconfirmed")
        .map((run) => ({
          status: run.status,
          sequence: run.sequence,
        })),
      recentApprovals: state.approvals.map(({ kind, status, decision }) => ({
        kind,
        status,
        decision: status === "requested" ? undefined : decision,
      })),
      context: state.context?.fragments.map(
        ({ source, bytes, state, redacted, truncated }) => ({
          source,
          bytes,
          state,
          redacted,
          truncated,
        }),
      ),
    },
    null,
    2,
  );
}
