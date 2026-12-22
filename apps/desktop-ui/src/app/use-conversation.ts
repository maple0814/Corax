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
import { CoraxRunnerClient, type RunnerState } from "../runner/client.js";
import { failureKey, type TranslationKey } from "../i18n/index.js";

export function useConversation() {
  const runner = useMemo(() => new CoraxRunnerClient(), []);
  const sendInFlightRef = useRef(false);
  const stopInFlight = useRef(false);
  const [conversation, dispatch] = useReducer(
    conversationReducer,
    initialConversationState,
  );
  const [runnerState, setRunnerState] = useState<RunnerState>("connecting");
  const [failure, setFailure] = useState<TranslationKey>();
  const [workspaceFailure, setWorkspaceFailure] = useState<TranslationKey>();
  const [workspaceSelecting, setWorkspaceSelecting] = useState(false);
  const workspaceSelectionInFlight = useRef(false);
  const [workspace, setWorkspace] = useState<string>();
  const [gitBranch, setGitBranch] = useState<string>();
  const [codexVersion, setCodexVersion] = useState<string>();
  const instance = useRef<string | undefined>(undefined);
  const { sessionId, turnId } = conversation;
  const isBusy =
    conversation.sessionCreationUnknown ||
    ["starting", "running", "interrupt_requested", "start_unknown"].includes(
      conversation.turnStatus,
    );
  const canStop = Boolean(turnId) && conversation.turnStatus === "running";
  const [draft, setDraft] = useState("");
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
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === "unsupported_protocol_version"
      )
        setFailure("protocolMismatch");
    }
  }, [runner]);

  useEffect(() => {
    runner.onEvent((event) => {
      dispatch({ type: "runner_event", event });
      if (event.type === "runner.exited") {
        setFailure("codexExited");
        setRunnerState("error");
      }
    });
    runner.onState((state, detail) => {
      setRunnerState(state);
      if (state === "error" && !document.documentElement.dataset.coraxFailure)
        setFailure(
          detail === "unsupported_protocol_version"
            ? "protocolMismatch"
            : "couldNotConnect",
        );
      if (state !== "ready") return;
      if (instance.current && instance.current !== runner.instanceId)
        dispatch({ type: "runner_changed" });
      instance.current = runner.instanceId;
      setWorkspace(runner.workspace);
      setCodexVersion(runner.codexVersion);
      setFailure(undefined);
      setWorkspaceFailure(undefined);
      void refreshComposerContext();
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
    else void connect();
    return () => {
      window.removeEventListener("corax-startup-failure", startupFailure);
      runner.disconnect();
    };
  }, [runner, connect, refreshComposerContext]);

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
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await invoke<string>("choose_workspace");
      runner.disconnect();
      dispatch({ type: "runner_changed" });
      setWorkspace(undefined);
      setGitBranch(undefined);
      setCodexVersion(undefined);
      setModels([]);
      setModelSelection(undefined);
      await connect();
      return true;
    } catch (error) {
      const code =
        typeof error === "string"
          ? error
          : error instanceof Error
            ? error.message
            : "";
      if (code !== "workspace_selection_cancelled")
        setWorkspaceFailure(
          code === "workspace_invalid"
            ? "workspaceInvalid"
            : code === "runner_shutdown_incomplete"
              ? "runnerShutdownIncomplete"
              : code === "workspace_selection_unavailable"
                ? "workspaceSelectionUnavailable"
                : "workspaceSelectionFailed",
        );
      return false;
    } finally {
      workspaceSelectionInFlight.current = false;
      setWorkspaceSelecting(false);
    }
  }, [connect, runner]);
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
        !workspace ||
        runnerState !== "ready" ||
        isBusy ||
        sendInFlightRef.current
      )
        return;
      sendInFlightRef.current = true;
      const cleanText = text.trim();
      dispatch({
        type: "send_requested",
        message: { id: crypto.randomUUID(), role: "user", text: cleanText },
      });
      setDraft("");
      try {
        const activeSessionId = sessionId ?? (await createSession());
        if (!activeSessionId) return;
        await invokeCommand("turn.send", {
          type: "turn.send",
          sessionId: activeSessionId,
          text: cleanText,
          ...(selection ? { selection } : {}),
        });
      } finally {
        sendInFlightRef.current = false;
      }
    },
    [
      createSession,
      invokeCommand,
      isBusy,
      modelSelection,
      runnerState,
      sessionId,
      workspace,
    ],
  );

  const stopTurn = useCallback(async (): Promise<void> => {
    if (!sessionId || !turnId || !canStop || stopInFlight.current) return;
    stopInFlight.current = true;
    await invokeCommand("turn.interrupt", {
      type: "turn.interrupt",
      sessionId,
    });
    stopInFlight.current = false;
  }, [canStop, invokeCommand, sessionId, turnId]);

  const respondToApproval = useCallback(
    async (approvalId: string, decision: ApprovalDecision): Promise<void> => {
      if (!sessionId) return;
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
    [runner, sessionId],
  );

  const newConversation = useCallback(async (): Promise<void> => {
    if (isBusy) return;
    if (sessionId) {
      const result = await invokeCommand("session.close", {
        type: "session.close",
        sessionId,
      });
      if (!result?.ok) return;
    } else {
      dispatch({ type: "reset" });
    }
  }, [invokeCommand, isBusy, sessionId]);

  return {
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
    dispatch,
    isBusy,
    canStop,
    draft,
    setDraft,
    sendTurn,
    respondToApproval,
    stopTurn,
    reconnect,
    selectWorkspace,
    newConversation,
  };
}
