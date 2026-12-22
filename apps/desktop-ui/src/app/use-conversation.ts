import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type { CoraxCommand } from "@corax/protocol";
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
  const [workspace, setWorkspace] = useState<string>();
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
  }, [runner, connect]);

  const reconnect = useCallback(() => {
    dispatch({ type: "clear_error" });
    setFailure(undefined);
    runner.disconnect();
    void connect();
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
    async (text: string): Promise<void> => {
      if (!text.trim() || isBusy || sendInFlightRef.current) return;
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
        });
      } finally {
        sendInFlightRef.current = false;
      }
    },
    [createSession, invokeCommand, isBusy, sessionId],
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
    dismissFailure: () => setFailure(undefined),
    workspace,
    codexVersion,
    conversation,
    dispatch,
    isBusy,
    canStop,
    draft,
    setDraft,
    sendTurn,
    stopTurn,
    reconnect,
    newConversation,
  };
}
