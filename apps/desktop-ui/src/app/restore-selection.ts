import type { CoraxRunnerClient } from "../runner/client.js";
import { sameProject } from "../runner/workspace.js";
import { matchesImport, type ImportSelection } from "./import-selection.js";
import type {
  ConversationAction,
  ConversationUiState,
} from "./conversation-state.js";

// A rejected open has not changed the selected stream. Once replay has
// started, however, a failure may mean the visible transcript is incomplete.
export async function restoreSelection(
  runner: Pick<CoraxRunnerClient, "command" | "restoreSession" | "workspace">,
  sessionId: string,
  recovery: ConversationUiState | "replacement" | undefined,
  current: () => boolean,
  dispatch: (action: ConversationAction) => void,
  expectedThread?: string,
  imported?: ImportSelection,
) {
  let result = await runner.command({
    type: "session.open",
    sessionId,
    historySource: "corax",
    includeTitle: true,
  });
  if (!current()) return;
  if (
    !result.ok &&
    (result.error?.code === "invalid_command_envelope" ||
      result.error?.code === "capability_unavailable")
  )
    result = await runner.command({
      type: "session.open",
      sessionId,
      historySource: "corax",
    });
  if (!current()) return;
  const reconnect = recovery === "replacement" ? undefined : recovery;
  if (
    !recovery &&
    !result.ok &&
    (result.sessionId === undefined || result.sessionId === sessionId) &&
    (result.threadId === undefined || result.threadId === expectedThread) &&
    [
      "session_scope_mismatch",
      "session_scope_unverified",
      "session_not_found",
    ].includes(result.error?.code ?? "")
  ) {
    dispatch({ type: "command_result", commandType: "session.open", result });
    return;
  }
  if (
    !result.ok ||
    result.sessionId !== sessionId ||
    !result.threadId ||
    (result.openedSession &&
      (!runner.workspace ||
        result.openedSession.id !== sessionId ||
        result.openedSession.threadId !== result.threadId ||
        !sameProject(runner.workspace, result.openedSession.workspace))) ||
    (imported &&
      (!matchesImport(imported, result.openedSession, runner.workspace) ||
        (!imported.listed &&
          (result.continuation !== "local" || result.readOnly !== false)))) ||
    (expectedThread !== undefined && result.threadId !== expectedThread) ||
    typeof result.readOnly !== "boolean" ||
    (reconnect &&
      (reconnect.sessionId !== sessionId ||
        result.threadId !== reconnect.threadId))
  )
    throw new Error("history_unavailable");
  if (
    reconnect &&
    result.readOnly === reconnect.historyReadOnly &&
    !reconnect.selectionBlocked
  ) {
    const continuation =
      !result.readOnly &&
      (result.continuation === "local" ||
        result.continuation === "resume" ||
        result.continuation === "live")
        ? result.continuation
        : undefined;
    if (
      result.nativePersistence !== reconnect.nativePersistence ||
      (continuation && continuation !== reconnect.continuation)
    )
      dispatch({
        type: "binding_notice",
        continuation,
        sessionId,
        threadId: result.threadId,
        nativePersistence: result.nativePersistence,
      });
    if (
      result.readOnly &&
      result.continuation !== "local" &&
      result.continuation !== "live" &&
      result.continuation !== "resume" &&
      (result.continuation !== reconnect.continuation ||
        result.rebuildPending !== reconnect.rebuildPending)
    ) {
      dispatch({
        type: "readonly_access",
        sessionId,
        threadId: result.threadId,
        continuation: result.continuation,
        rebuildPending: result.rebuildPending,
      });
    }
    await runner.restoreSession(
      sessionId,
      result.threadId,
      reconnect.lastSequence,
    );
    await restoreLatestTranscript(
      runner,
      sessionId,
      result.threadId,
      current,
      dispatch,
    );
  } else {
    dispatch({ type: "command_result", commandType: "session.open", result });
    await runner.restoreSession(sessionId, result.threadId);
    await restoreLatestTranscript(
      runner,
      sessionId,
      result.threadId,
      current,
      dispatch,
    );
  }
  if (current()) return result.openedSession ?? imported?.listed;
}

async function restoreLatestTranscript(
  runner: Pick<CoraxRunnerClient, "command">,
  sessionId: string,
  threadId: string,
  current: () => boolean,
  dispatch: (action: ConversationAction) => void,
) {
  const result = await runner.command({
    type: "session.transcript",
    sessionId,
    threadId,
  });
  if (!current()) return;
  if (
    !result.ok ||
    result.sessionId !== sessionId ||
    result.threadId !== threadId ||
    !result.transcript
  )
    throw new Error("history_unavailable");
  dispatch({
    type: "transcript_page",
    mode: "replace",
    page: result.transcript,
  });
}
