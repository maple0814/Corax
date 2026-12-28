import { useLayoutEffect, useReducer, useState } from "react";
import type { CoraxRunnerClient } from "../runner/client.js";
import { AttemptFeedback } from "../features/workbench/attempt-feedback.js";
import { acceptsSteering } from "../features/workbench/run-controls.js";
import { attemptKey } from "../features/workbench/workflow-attempts.js";
import type { AttemptCommand, SteerCommand } from "@corax/protocol";
import { RunStop, runStopTarget } from "../features/workbench/run-stop.js";
import type { ConversationUiState } from "./conversation-state.js";

export function useRunStop(
  runner: CoraxRunnerClient,
  conversation: ConversationUiState,
  workspace: string | undefined,
  instanceId: string | undefined,
  ready: boolean,
) {
  const [ledger] = useState(() => new RunStop());
  const [attempts] = useState(() => new AttemptFeedback());
  const [, refresh] = useReducer((value: number) => value + 1, 0);
  const target = runStopTarget({ workspace, instanceId }, conversation);
  const status = ledger.status(target);
  const attemptActions = attempts.snapshot(target);
  const connected = runner.connectionGuard();
  const currentRequest = ledger.guard(target);
  const currentAttempt = attempts.guard(target);
  useLayoutEffect(() => {
    ledger.retain(target, ready);
    const changed = attempts.retain(target, conversation, ready);
    if (changed || ledger.status(target) !== status) refresh();
  }, [target, ready, ledger, status, attempts, conversation]);
  useLayoutEffect(
    () => () => {
      ledger.retain(undefined, false);
      attempts.clear();
    },
    [ledger, attempts],
  );
  function current(view: ConversationUiState) {
    return (
      connected() &&
      currentRequest() &&
      !!target &&
      target.key === runStopTarget(runner, view)?.key
    );
  }
  return {
    canStop: !!target && ready && (!status || status === "refused"),
    view:
      status || attemptActions
        ? { ...conversation, runStop: status, attemptActions }
        : conversation,
    steer: async (view: ConversationUiState, command: SteerCommand) => {
      const action = attempts
        .snapshot(target)
        ?.get(attemptKey(command.runId, command.stepId, command.attempt));
      if (
        !ready ||
        !target ||
        !current(view) ||
        (status && status !== "refused") ||
        (action && action !== "refused") ||
        !acceptsSteering(view, command)
      )
        return "denied" as const;
      const result = await runner.command(command);
      if (
        !connected() ||
        (result.sessionId && result.sessionId !== command.sessionId) ||
        (result.threadId && result.threadId !== target.threadId)
      )
        return "unknown" as const;
      if (!result.ok && result.error?.code === "steer_refused")
        return "denied" as const;
      // The committed event, never the transport response, proves acceptance.
      return result.ok && result.sessionId === command.sessionId
        ? ("pending" as const)
        : ("unknown" as const);
    },
    intervene: async (view: ConversationUiState, command: AttemptCommand) => {
      if (
        !ready ||
        !target ||
        !current(view) ||
        !currentAttempt(command) ||
        (status && status !== "refused")
      )
        return false;
      return attempts.send(
        target,
        view,
        command,
        (cmd) => runner.command(cmd),
        connected,
        refresh,
      );
    },
    cancel: async (view: ConversationUiState) => {
      if (!ready || !target || !current(view)) return;
      await ledger.request(
        target,
        (cmd) => runner.command(cmd),
        connected,
        refresh,
      );
    },
  };
}
