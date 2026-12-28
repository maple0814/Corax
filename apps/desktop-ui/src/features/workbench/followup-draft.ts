import type { SetStateAction } from "react";
import type { ConversationUiState } from "../../app/conversation-state.js";

export type FollowupDraft = {
  workspace: string;
  occupied: boolean;
  fill: (text: string) => void;
};

export function followupDraft(
  draft: string,
  edit: (value: SetStateAction<string>) => void,
  close: () => void,
): Omit<FollowupDraft, "workspace"> {
  return {
    occupied: !!draft,
    fill(text) {
      if (draft) return;
      // A keystroke may already be queued since the last render.
      edit((previous) => previous || text);
      close();
    },
  };
}

export function canReceiveDraft(c: ConversationUiState, connected: boolean) {
  return (
    connected &&
    !!c.sessionId &&
    !!c.threadId &&
    !c.historyReadOnly &&
    !c.selectionBlocked &&
    !c.activeRun &&
    c.turnStatus !== "start_unknown"
  );
}
