import { useEffect, useMemo, useState } from "react";
import type { ModelSelection } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { CoraxRunnerClient } from "../../runner/client.js";
import { draftScope, useDraftChoice } from "./draft-binding.js";

type Client = Pick<CoraxRunnerClient, "connectionGuard" | "command">;

// The user's draft override is cleared on acceptance. The observed setting
// remains available for local continuation without becoming a draft choice.
export function useThreadModel(
  runner: Client,
  workspace: string | undefined,
  instance: string | undefined,
  ready: boolean,
  conversation: ConversationUiState,
) {
  const { sessionId, threadId, turnStatus, turnId, continuation } =
    conversation;
  const owner = draftScope(workspace, instance, conversation);
  const choice = useDraftChoice<ModelSelection>(owner);
  const sequence = conversation.runs[0]?.sequence;
  const online = ready && !conversation.historyReadOnly;
  // A turn can finish between two renders. Include its terminal sequence but
  // do not fetch on every streaming delta or usage sample.
  const read = useMemo(
    () => ({ owner, online, continuation, turnId, turnStatus, sequence }),
    [owner, online, continuation, turnId, turnStatus, sequence],
  );
  const [snapshot, setSnapshot] = useState<{
    read: typeof read;
    value: ModelSelection;
    compactReady?: true;
  }>();
  useEffect(() => {
    if (
      !online ||
      !sessionId ||
      !threadId ||
      turnStatus === "starting" ||
      turnStatus === "start_unknown"
    )
      return;
    const connected = runner.connectionGuard();
    let active = true;
    void runner
      .command({ type: "session.status", sessionId })
      .then((result) => {
        if (
          active &&
          connected() &&
          result.ok &&
          result.sessionId === sessionId &&
          result.threadId === threadId &&
          result.nativeSelection
        )
          setSnapshot({
            read,
            value: result.nativeSelection,
            compactReady: result.compactReady,
          });
      })
      .catch(() => {
        // Replay may supply the local model, never the live compact capability.
      });
    return () => {
      active = false;
    };
  }, [runner, read, online, sessionId, threadId, turnStatus]);

  return {
    threadModel:
      snapshot?.read === read
        ? snapshot.value
        : continuation === "local"
          ? conversation.lastNativeSelection
          : undefined,
    compactReady: snapshot?.read === read && snapshot.compactReady === true,
    modelSelection: choice.value,
    setModelSelection: choice.choose,
    accepted: choice.clear,
  };
}
