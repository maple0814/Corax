import { runEnded } from "@corax/protocol";
import { invoke } from "@tauri-apps/api/core";
import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type {
  ApprovalDecision,
  CoraxCommand,
  ModelOption,
  ModelSelection,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type RunnerCommandType,
} from "./conversation-reducer.js";
import {
  CoraxRunnerClient,
  packaged,
  type RunnerState,
} from "../runner/client.js";
import { useSessionHistory } from "./use-session-history.js";
import { failureKey, type TranslationKey } from "../i18n/index.js";

export function useConversation() {
  const runner = useMemo(() => new CoraxRunnerClient(), []);
  const sendInFlightRef = useRef(false);
  const stopInFlight = useRef(false);
  const [conversation, dispatch] = useReducer(
    conversationReducer,
    initialConversationState,
  );
  const conversationRef = useRef(conversation);
  conversationRef.current = conversation;
  const [runnerState, setRunnerState] = useState<RunnerState>("connecting");
  const [failure, setFailure] = useState<TranslationKey>();
  const [workspaceFailure, setWorkspaceFailure] = useState<TranslationKey>();
  const [workspaceSelecting, setWorkspaceSelecting] = useState(false);
  const workspaceSelectionInFlight = useRef(false);
  const [workspace, setWorkspace] = useState<string>();
  const [gitBranch, setGitBranch] = useState<string>();
  const [codexVersion, setCodexVersion] = useState<string>();
  const instance = useRef<string | undefined>(undefined);
  const {
    sessions,
    setSessions,
    refreshSessions,
    restore,
    restoring,
    invalidate,
  } = useSessionHistory(
    runner,
    conversationRef,
    dispatch,
    setRunnerState,
    setFailure,
  );
  const { sessionId, turnId } = conversation;
  const lastFact = conversation.facts?.at(-1);
  const running =
    !!lastFact && !runEnded(lastFact) && !conversation.historyReadOnly;
  const isBusy =
    running ||
    conversation.sessionCreationUnknown ||
    ["starting", "running", "interrupt_requested", "start_unknown"].includes(
      conversation.turnStatus,
    );
  const canStop =
    running || (Boolean(turnId) && conversation.turnStatus === "running");
  const [draft, setDraft] = useState("");
  const [executor, setExecutor] = useState("");
  const [apiEnabled, setApiEnabled] = useState(false);
  useEffect(() => {
    setExecutor("");
  }, [workspace]);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [modelSelection, setModelSelection] = useState<
    ModelSelection | undefined
  >();

  const refreshComposerContext = useCallback(async (): Promise<void> => {
    try {
      const [workspaceResult, modelsResult] = await Promise.all([
        runner.command({ type: "workspace.status" }),
        runner.command({ type: "models.list" }),
      ]);
      if (workspaceResult.ok) setGitBranch(workspaceResult.gitBranch);
      if (modelsResult.ok && modelsResult.models) {
        setApiEnabled(!!modelsResult.apiEnabled);
        setModels(modelsResult.models);
        setModelSelection((current) =>
          current &&
          modelsResult.models?.some((model) => model.id === current.id)
            ? current
            : undefined,
        );
      } else {
        setModels([]);
        setModelSelection(undefined);
      }
    } catch {
      setModels([]);
      setModelSelection(undefined);
    }
  }, [runner]);

  const connect = useCallback(async () => {
    try {
      await runner.connect();
      return true;
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "unsupported_protocol_version"
      )
        setFailure("protocolMismatch");
      return false;
    }
  }, [runner]);

  const openSession = useCallback(
    async (selected: string) => {
      if (
        runnerState !== "ready" ||
        isBusy ||
        sendInFlightRef.current ||
        restoring.current
      )
        return;
      setDraft("");
      await restore({ sessionId: selected });
    },
    [runnerState, isBusy, restore, restoring],
  );

  useEffect(() => {
    runner.onEvent((event, historical) => {
      dispatch({ type: "runner_event", event });
      if (historical) return;
      if (
        event.type === "session.started" ||
        event.type === "session.status" ||
        event.type === "turn.completed" ||
        event.type === "turn.failed" ||
        event.type === "turn.interrupted"
      )
        void refreshSessions().catch(() => setFailure("historyUnavailable"));
      if (event.type === "runner.exited") {
        invalidate();
        setFailure("codexExited");
        setRunnerState("error");
      }
    });
    runner.onState((state, detail) => {
      if (state !== "ready") {
        invalidate();
        setRunnerState(state);
      }
      if (state === "error" && !document.documentElement.dataset.coraxFailure)
        setFailure(
          detail === "unsupported_protocol_version"
            ? "protocolMismatch"
            : "couldNotConnect",
        );
      if (state !== "ready") return;
      const cold = instance.current !== runner.instanceId;
      if (cold) {
        dispatch({ type: "runner_changed" });
        conversationRef.current = initialConversationState;
      }
      const connectedId = runner.instanceId;
      setWorkspace(runner.workspace);
      setCodexVersion(runner.codexVersion);
      setFailure(runner.retained ? "retainedReceipts" : undefined);
      setWorkspaceFailure(undefined);
      void refreshComposerContext();
      void restore({ cold }).then((ready) => {
        if (ready) instance.current = connectedId;
      });
    });
    const startupFailure = () => {
      const code = document.documentElement.dataset.coraxFailure;
      if (code) {
        setFailure(failureKey(code));
        setRunnerState("error");
      }
    };
    window.addEventListener("corax-startup-failure", startupFailure);
    if (document.documentElement.dataset.coraxFailure) startupFailure();
    else if (packaged) setRunnerState("disconnected");
    else void connect();
    return () => {
      window.removeEventListener("corax-startup-failure", startupFailure);
      invalidate();
      runner.disconnect();
    };
  }, [
    runner,
    connect,
    refreshComposerContext,
    refreshSessions,
    restore,
    invalidate,
  ]);

  const reconnect = useCallback(() => {
    dispatch({ type: "clear_error" });
    setFailure(undefined);
    runner.disconnect();
    void connect();
  }, [connect, runner]);
  const selectWorkspace = useCallback(async (): Promise<boolean> => {
    if (workspaceSelectionInFlight.current) return false;
    workspaceSelectionInFlight.current = true;
    setWorkspaceSelecting(true);
    setWorkspaceFailure(undefined);
    const clearWorkspace = () => {
      invalidate();
      runner.disconnect();
      instance.current = undefined;
      dispatch({ type: "runner_changed" });
      conversationRef.current = initialConversationState;
      setDraft("");
      setSessions([]);
      setWorkspace(undefined);
      setGitBranch(undefined);
      setCodexVersion(undefined);
      setModels([]);
      setModelSelection(undefined);
      setFailure(undefined);
      setRunnerState("disconnected");
    };
    try {
      await invoke<string>("choose_workspace");
      clearWorkspace();
      return await connect();
    } catch (error) {
      const code =
        typeof error === "string"
          ? error
          : error instanceof Error
            ? error.message
            : "";
      if (
        ![
          "workspace_selection_cancelled",
          "workspace_invalid",
          "workspace_selection_unavailable",
          "workspace_selection_busy",
        ].includes(code)
      )
        clearWorkspace();
      if (code !== "workspace_selection_cancelled")
        setWorkspaceFailure(
          code === "workspace_invalid"
            ? "workspaceInvalid"
            : code === "runner_shutdown_incomplete"
              ? "runnerShutdownIncomplete"
              : code === "workspace_selection_unavailable"
                ? "workspaceSelectionUnavailable"
                : failureKey(code) === "commandFailed"
                  ? "workspaceSelectionFailed"
                  : failureKey(code),
        );
      return false;
    } finally {
      workspaceSelectionInFlight.current = false;
      setWorkspaceSelecting(false);
    }
  }, [connect, runner, setSessions, invalidate]);
  const invokeCommand = useCallback(
    async (commandType: RunnerCommandType, command: CoraxCommand) => {
      try {
        const result = await runner.command(command);
        dispatch({ type: "command_result", commandType, result });
        return result;
      } catch {
        dispatch({
          type: "command_transport_failed",
          commandType,
          message:
            commandType === "turn.interrupt" ? "couldNotStop" : "sendUnknown",
        });
        return undefined;
      }
    },
    [runner],
  );

  const createSession = useCallback(async (): Promise<string | undefined> => {
    const result = await invokeCommand("session.create", {
      type: "session.create",
    });
    return result?.ok && typeof result.sessionId === "string"
      ? result.sessionId
      : undefined;
  }, [invokeCommand]);

  const sendTurn = useCallback(
    async (
      text: string,
      selection: ModelSelection | undefined = modelSelection,
    ): Promise<void> => {
      if (
        !text.trim() ||
        text.trim() === "/plan" ||
        !workspace ||
        conversation.historyReadOnly ||
        runnerState !== "ready" ||
        isBusy ||
        sendInFlightRef.current
      )
        return;
      sendInFlightRef.current = true;
      const cleanText = text.trim();
      const messageId = crypto.randomUUID();
      dispatch({
        type: "send_requested",
        message: { id: messageId, role: "user", text: cleanText },
      });
      setDraft("");
      try {
        const activeSessionId = sessionId ?? (await createSession());
        if (!activeSessionId) return;
        await invokeCommand("turn.send", {
          type: "turn.send",
          sessionId: activeSessionId,
          messageId,
          text: cleanText,
          ...(executor && /^\/plan\s/.test(cleanText) ? { executor } : {}),
          ...(selection ? { selection } : {}),
        });
      } finally {
        sendInFlightRef.current = false;
      }
    },
    [
      createSession,
      executor,
      invokeCommand,
      isBusy,
      modelSelection,
      runnerState,
      conversation.historyReadOnly,
      sessionId,
      workspace,
    ],
  );

  const stopTurn = useCallback(async (): Promise<void> => {
    if (sessionId && running && lastFact) {
      try {
        const result = await runner.command({
          type: "run.cancel",
          sessionId,
          revisionId: lastFact.revisionId,
          hash: lastFact.hash,
        });
        if (!result.ok) setFailure("runRefused");
      } catch {
        setFailure("runRefused");
      }
      return;
    }
    if (!sessionId || !turnId || !canStop || stopInFlight.current) return;
    stopInFlight.current = true;
    await invokeCommand("turn.interrupt", {
      type: "turn.interrupt",
      sessionId,
    });
    stopInFlight.current = false;
  }, [canStop, invokeCommand, sessionId, turnId, running, lastFact, runner]);

  const respondToApproval = useCallback(
    async (approvalId: string, decision: ApprovalDecision): Promise<void> => {
      if (
        !sessionId ||
        conversation.historyReadOnly ||
        restoring.current ||
        runnerState !== "ready"
      )
        return;
      dispatch({ type: "approval_response_requested", approvalId, decision });
      try {
        const result = await runner.command({
          type: "approval.respond",
          sessionId,
          approvalId,
          decision,
        });
        dispatch({ type: "approval_response_result", approvalId, result });
      } catch {
        // A response may have reached Codex before the socket failed. Keep the
        // approval unresolved until the authoritative approval event arrives.
        dispatch({
          type: "approval_response_transport_failed",
          approvalId,
          message: "approvalResponseUnknown",
        });
      }
    },
    [runner, sessionId, conversation.historyReadOnly, runnerState, restoring],
  );

  const newConversation = useCallback(async (): Promise<void> => {
    if (isBusy || restoring.current || runnerState !== "ready") return;
    if (conversation.historyReadOnly) {
      dispatch({ type: "reset" });
      return;
    }
    if (sessionId) {
      const result = await invokeCommand("session.close", {
        type: "session.close",
        sessionId,
      });
      if (!result?.ok) return;
    } else {
      dispatch({ type: "reset" });
    }
  }, [
    conversation.historyReadOnly,
    dispatch,
    runnerState,
    restoring,
    invokeCommand,
    isBusy,
    sessionId,
  ]);

  return {
    executor,
    setExecutor,
    apiEnabled,
    exportReport: async (runId: string) => {
      if (!sessionId) throw new Error("missing_session");
      const result = await runner.command({
        type: "report.export",
        sessionId,
        runId,
      });
      if (!result.ok || !result.reportName) throw new Error("report_failed");
      return result.reportName;
    },
    reviewPlan: async (
      view: import("@corax/protocol").PlanView,
      decision: import("@corax/protocol").ReviewDecision | "start",
    ) => {
      if (
        isBusy ||
        !sessionId ||
        sessionId !== view.revision.sessionId ||
        conversation.historyReadOnly
      )
        return false;
      try {
        if (decision === "start")
          return (
            await runner.command({
              type: "run.start",
              sessionId,
              hash: view.revision.hash,
              revisionId: view.revision.revisionId,
            })
          ).ok;
        const result = await runner.command({
          type: "plan.review",
          sessionId,
          decision,
          hash: view.revision.hash,
          revisionId: view.revision.revisionId,
        });
        if (result.ok && decision === "revision_requested")
          setDraft((previous) => previous || "/plan ");
        return result.ok;
      } catch {
        return false;
      }
    },
    extension: async (input: import("@corax/protocol").ExtensionCommand) => {
      const result = await runner.command(input);
      if (!result.ok || !result.extension) throw new Error("extension_failed");
      return result.extension;
    },
    memory: async (input: import("@corax/protocol").MemoryCommand) => {
      const result = await runner.command({
        ...input,
        ...(executor ? { executor } : {}),
        ...(sessionId ? { sessionId } : {}),
      });
      if (!result.ok || !result.memories) throw new Error("memory_refused");
      return result.memories;
    },
    backupHistory: async () => {
      const result = await runner.command({ type: "history.backup" });
      if (!result.ok || !result.backupName) throw new Error("backup_failed");
      return result.backupName;
    },
    runnerState,
    failure,
    workspaceFailure,
    workspaceSelecting,
    dismissFailure: () => {
      setFailure(undefined);
      setWorkspaceFailure(undefined);
    },
    workspace,
    gitBranch,
    models,
    modelSelection,
    setModelSelection,
    codexVersion,
    conversation,
    sessions,
    dispatch,
    isBusy,
    canStop,
    draft,
    setDraft,
    sendTurn,
    openSession,
    respondToApproval,
    stopTurn,
    reconnect,
    selectWorkspace,
    newConversation,
  };
}
