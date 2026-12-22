import { randomUUID } from "node:crypto";

export type ContextSnapshot = {
  id: string;
  capturedAt: string;
  workspace: {
    path: string;
    provenance: "runner-selected-workspace";
  };
  conversation: {
    sessionId: string;
    threadId: string;
    provenance: "corax-session-thread";
  };
};

export function createContextSnapshot(input: {
  workspace: string;
  sessionId: string;
  threadId: string;
}): ContextSnapshot {
  return {
    id: randomUUID(),
    capturedAt: new Date().toISOString(),
    workspace: {
      path: input.workspace,
      provenance: "runner-selected-workspace",
    },
    conversation: {
      sessionId: input.sessionId,
      threadId: input.threadId,
      provenance: "corax-session-thread",
    },
  };
}
