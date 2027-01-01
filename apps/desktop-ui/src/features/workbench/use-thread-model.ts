import { useEffect, useMemo, useState } from "react";
import type { ModelSelection, SessionRuntimeStatus } from "@corax/protocol";
import { watchSessionStatus } from "./session-status.js";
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
    value?: ModelSelection;
    compactReady?: true;
    runtime?: SessionRuntimeStatus;
  }>();
  const approvals = conversation.approvals.filter(
    (entry) => entry.status === "requested",
  ).length;
  const inputs = conversation.userInputs.filter(
    (entry) => entry.status === "pending",
  ).length;
  const children = conversation.instances?.filter(
    (entry) => entry.role === "child" && entry.state === "running",
  ).length;
  const [refresh, reload] = useState(0);
  const run = conversation.activeRun?.runId;
  useEffect(() => {
    if (
      !online ||
      !sessionId ||
      !threadId ||
      turnStatus === "starting" ||
      turnStatus === "start_unknown"
    )
      return;
    return watchSessionStatus(
      runner,
      sessionId,
      threadId,
      !!run || turnStatus === "running" || turnStatus === "interrupt_requested",
      (result) => {
        setSnapshot(
          result
            ? {
                read,
                value: result.nativeSelection,
                compactReady: result.compactReady,
                runtime: result.runtime,
              }
            : undefined,
        );
      },
    );
  }, [
    runner,
    read,
    online,
    sessionId,
    threadId,
    turnStatus,
    approvals,
    inputs,
    children,
    run,
    refresh,
  ]);

  return {
    threadModel:
      snapshot?.read === read && snapshot.value
        ? snapshot.value
        : continuation === "local"
          ? conversation.lastNativeSelection
          : undefined,
    compactReady: snapshot?.read === read && snapshot.compactReady === true,
    runtimeStatus: snapshot?.read === read ? snapshot.runtime : undefined,
    async controlResource(
      generation: string,
      action: import("@corax/protocol").ResourceControl["action"],
    ) {
      if (!online || !sessionId || !threadId || snapshot?.read !== read)
        return false;
      const connected = runner.connectionGuard();
      try {
        const result = await runner.command({
          type: "runtime.control",
          sessionId,
          threadId,
          generation,
          action,
        });
        return (
          connected() &&
          result.ok &&
          result.sessionId === sessionId &&
          result.threadId === threadId
        );
      } finally {
        if (connected()) reload((n) => n + 1);
      }
    },
    modelSelection: choice.value,
    setModelSelection: choice.choose,
    accepted: choice.clear,
  };
}
