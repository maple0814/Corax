import {
  useCallback,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
} from "react";
import type { SessionSummary } from "@corax/protocol";
import type { CoraxRunnerClient, RunnerState } from "../runner/client.js";
import type { TranslationKey } from "../i18n/index.js";
import type {
  ConversationAction,
  ConversationUiState,
} from "./conversation-state.js";

export function useSessionHistory(
  runner: CoraxRunnerClient,
  current: RefObject<ConversationUiState>,
  dispatch: Dispatch<ConversationAction>,
  setRunnerState: Dispatch<RunnerState>,
  setFailure: Dispatch<TranslationKey | undefined>,
) {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const generation = useRef(0);
  const listRequest = useRef(0);
  const restoring = useRef(false);
  const invalidate = useCallback(() => {
    generation.current++;
    listRequest.current++;
    restoring.current = false;
  }, []);
  const refreshSessions = useCallback(async () => {
    const request = ++listRequest.current;
    const result = await runner.command({ type: "session.list" });
    if (!result.ok || !result.sessions) throw new Error("history_unavailable");
    if (request === listRequest.current) setSessions(result.sessions);
    return result.sessions;
  }, [runner]);
  const restore = useCallback(
    async (target: { sessionId: string } | { cold: boolean }) => {
      if (restoring.current) return;
      restoring.current = true;
      const request = ++generation.current;
      setRunnerState("connecting");
      try {
        const selected =
          "sessionId" in target
            ? target.sessionId
            : (await refreshSessions())[0]?.id;
        if (request !== generation.current) return;
        if ("cold" in target && !target.cold) {
          const { sessionId, lastSequence } = current.current;
          if (sessionId) {
            const result = await runner.command({
              type: "session.open",
              sessionId,
            });
            if (request !== generation.current) return;
            if (
              !result.ok ||
              result.sessionId !== sessionId ||
              result.threadId !== current.current.threadId ||
              typeof result.readOnly !== "boolean"
            )
              throw new Error("history_unavailable");
            if (result.readOnly !== current.current.historyReadOnly) {
              dispatch({
                type: "command_result",
                commandType: "session.open",
                result,
              });
              await runner.restoreSession(sessionId);
            } else await runner.restoreSession(sessionId, lastSequence);
          } else await runner.restoreSession();
        } else {
          if (selected) {
            const result = await runner.command({
              type: "session.open",
              sessionId: selected,
            });
            if (request !== generation.current) return;
            if (
              !result.ok ||
              result.sessionId !== selected ||
              !result.threadId ||
              typeof result.readOnly !== "boolean"
            )
              throw new Error("history_unavailable");
            dispatch({
              type: "command_result",
              commandType: "session.open",
              result,
            });
          }
          await runner.restoreSession(selected);
        }
        if (request === generation.current) {
          setRunnerState("ready");
          return true;
        }
      } catch {
        if (request !== generation.current) return;
        runner.disconnect();
        setFailure("historyUnavailable");
        setRunnerState("error");
      } finally {
        if (request === generation.current) restoring.current = false;
      }
    },
    [runner, dispatch, current, setFailure, setRunnerState, refreshSessions],
  );
  return {
    sessions,
    setSessions,
    refreshSessions,
    restore,
    restoring,
    invalidate,
  };
}
