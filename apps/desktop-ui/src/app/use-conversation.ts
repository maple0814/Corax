import { managedFor } from "@corax/protocol";
import { useContext } from "react";
import { PreferencesContext } from "../features/preferences/runtime.js";
import { uncertainSend } from "./conversation-state.js";
import { supports, modelConnection, relayProfile } from "@corax/protocol";
import {
  composerSelection,
  composerModels,
  composerBinding,
} from "../features/workbench/composer-models.js";
import { hasTarget } from "@corax/protocol";
import { remoteModelSelection } from "../features/workbench/model-selection.js";
import { useThreadModel } from "../features/workbench/use-thread-model.js";
import { draftScope } from "../features/workbench/draft-binding.js";
import {
  approvalAvailable,
  offersDecision,
} from "../features/workbench/approval-projection.js";
import { useRunStop } from "./use-run-stop.js";
import { useComposerContext } from "./use-composer-context.js";
import {
  canSubmitAgent,
  composerAgent,
} from "../features/workbench/composer-agent.js";
import { useProviders } from "./use-providers.js";
import { useChatPermission } from "../features/workbench/use-chat-permission.js";
import { useMainAgent } from "../features/workbench/use-main-agent.js";
import { sessionReplyPreview } from "../features/sessions/session-preview.js";
import type { AgentPolicy } from "@corax/protocol";
import { selectedWorkspace } from "../runner/workspace.js";
import { WindowSelection } from "./window-selection.js";
import { reloadTarget } from "./import-selection.js";
import { useDeskClient } from "../features/composer/desk-client.js";
import { useDeskHistory } from "../features/composer/use-desk-history.js";
import type { DeskControl } from "../features/composer/desk-control.js";
import { useOutbox } from "../features/composer/use-outbox.js";
import type { QueuedMessage } from "../features/composer/queue.js";
import { useMaterials } from "../features/composer/use-materials.js";
import { textOwner } from "./window-selection.js";
import { useResumeState } from "../features/sessions/use-resume-state.js";
import { useWindowDrafts } from "./use-window-drafts.js";
import {
  latestUserRequest,
  planLocksComposer,
  planRevisionDraft,
} from "../features/workbench/plan-composer.js";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type {
  ApprovalDecision,
  CoraxCommand,
  CoraxCommandResultEnvelope,
  ModelSelection,
  UserInputAnswers,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type RunnerCommandType,
} from "./conversation-reducer.js";
import { CoraxRunnerClient, type RunnerState } from "../runner/client.js";
import { storageApi } from "../runner/storage.js";
import { useSessionHistory } from "./use-session-history.js";
import { failureKey, type TranslationKey } from "../i18n/index.js";
import { refreshHistoryForLiveEvent } from "./history-refresh.js";

export function useConversation(
  slot?: import("../runner/workspace.js").OpenProject,
) {
  const runner = useMemo(() => new CoraxRunnerClient(slot), [slot]);
  return useRunnerConversation(runner);
}

export function useRunnerConversation(runner: CoraxRunnerClient) {
  const forkInFlight = useRef(false);
  const sendInFlightRef = useRef(false);
  const closing = useRef(false);
  const stopInFlight = useRef(false);
  const approvalsInFlight = useRef(new Set<string>());
  const userInputsInFlight = useRef(new Set<string>());
  const [conversation, dispatch] = useReducer(
    conversationReducer,
    initialConversationState,
  );
  const conversationRef = useRef(conversation);
  conversationRef.current = conversation;
  const [runnerState, setRunnerState] = useState<RunnerState>("disconnected");
  const [replaying, setReplaying] = useState(false);
  useEffect(() => runner.onReplayChange(setReplaying), [runner]);
  const [failure, setFailure] = useState<TranslationKey>();
  const [workspaceFailure, setWorkspaceFailure] = useState<TranslationKey>();
  const [workspaceSelecting, setWorkspaceSelecting] = useState(false);
  const workspaceSelectionInFlight = useRef(false);
  const [workspace, setWorkspace] = useState<string>();
  const [unassociated, setUnassociated] = useState(false);
  const [codexVersion, setCodexVersion] = useState<string>();
  const {
    gitBranch,
    policy,
    setPolicy,
    claudeProfile,
    geminiProfile,
    receivedProfile,
    models,
    apiEnabled,
    resetContext,
    refreshComposerContext,
    loadNativeModels,
  } = useComposerContext(runner);
  const profile =
    runnerState === "ready" && !workspaceSelecting
      ? receivedProfile
      : undefined;
  const instance = useRef<string | undefined>(undefined);
  const [runnerId, setRunnerId] = useState<string>();
  const storage = useMemo(
    () =>
      !workspaceSelecting &&
      workspace &&
      runnerId &&
      (runnerState === "ready" || runnerState === "error")
        ? storageApi(runner, workspace, runnerId, runnerState === "ready")
        : undefined,
    [runner, workspace, runnerId, runnerState, workspaceSelecting],
  );
  const [selectionHistory] = useState(() => new WindowSelection());
  const { draft, setDraft, edit, watchEdits, refill } = useWindowDrafts(
    workspace,
    runnerId,
    conversation,
  );
  useLayoutEffect(() => {
    if (workspace && runnerState === "ready" && !conversation.selectionBlocked)
      selectionHistory.remember(workspace, conversation);
  }, [
    workspace,
    runnerState,
    selectionHistory,
    conversation.sessionId,
    conversation.threadId,
    conversation.selectionBlocked,
  ]);
  const {
    sessions,
    setSessions,
    refreshSessions,
    sessionPage,
    loadMoreSessions,
    searchMessages,
    renameSession,
    library,
    organizing,
    sessionTitlesSupported,
    restore,
    restoring,
    invalidate,
  } = useSessionHistory(
    runner,
    conversationRef,
    dispatch,
    setRunnerState,
    setFailure,
    selectionHistory,
  );
  const resume = useResumeState(
    runner,
    workspace,
    conversation,
    !!library &&
      runnerState === "ready" &&
      !conversation.selectionBlocked &&
      sessions.some((row) => row.hasDraft !== undefined),
    draft,
    setDraft,
    setSessions,
  );
  const { sessionId, turnId } = conversation;
  const runStop = useRunStop(
    runner,
    conversation,
    workspace,
    runnerId,
    runnerState === "ready" && !workspaceSelecting,
  );
  const manageChannel = useCallback(
    (command: import("@corax/protocol").ChannelCommand) =>
      runner.command(command),
    [runner],
  );
  const extension = useCallback(
    async (input: import("@corax/protocol").ExtensionCommand) => {
      const current = runner.connectionGuard();
      const result = await runner.command(input);
      if (!current() || !result.ok || !result.extension)
        throw new Error("extension_failed");
      return result.extension;
    },
    [runner],
  );
  const requestAgentAuth = useCallback(
    (input: import("@corax/protocol").AgentAuthCommand) =>
      runner.command(input),
    [runner],
  );
  const running = !!conversation.activeRun && !conversation.historyReadOnly;
  const isBusy =
    running ||
    conversation.sessionCreationUnknown ||
    ["starting", "running", "interrupt_requested", "start_unknown"].includes(
      conversation.turnStatus,
    );
  const canStop =
    runnerState === "ready" &&
    (running
      ? runStop.canStop
      : Boolean(turnId) && conversation.turnStatus === "running");
  const scope = draftScope(workspace, runnerId, conversation);
  const {
    providers,
    providerError,
    providerBusy,
    providerDiscovery,
    manageProvider,
    probeProvider,
    resetProviders,
  } = useProviders(runner);
  const catalog = useMemo(
    () => composerModels(models, providerBusy ? undefined : providers),
    [models, providers, providerBusy],
  );
  const {
    threadModel,
    modelSelection: draftModel,
    setModelSelection,
    accepted,
    compactReady,
    runtimeStatus,
    controlResource,
  } = useThreadModel(
    runner,
    workspace,
    runnerId,
    runnerState === "ready" && !workspaceSelecting,
    conversation,
  );

  const mainAgent = useMainAgent(
    runner,
    conversation,
    setDraft,
    scope,
    draft,
    runnerState === "ready" && !workspaceSelecting,
    {
      models,
      setModelSelection,
      modelSelection: draftModel,
      threadModel,
      policy,
      providers,
      providerBusy,
      busy: isBusy,
    },
  );
  const { modelSelection } = mainAgent;
  useEffect(() => {
    if (
      runnerState === "ready" &&
      providers &&
      (mainAgent.selected === "codex" ||
        providers.local ||
        providers.localProviders?.some((p) => p.id === "codex"))
    )
      loadNativeModels();
  }, [mainAgent.selected, providers, runnerState, loadNativeModels]);
  const materials = useMaterials(
    textOwner(workspace, runnerId, conversation) ?? scope,
    () => edit((s) => s),
  );
  const {
    general: { defaultPermission },
  } = useContext(PreferencesContext);
  const connection = modelConnection(providers, mainAgent.selected);
  const permission = useChatPermission(
    scope,
    sessionId,
    defaultPermission,
    () => setFailure("permissionSaveError"),
    mainAgent.selected,
    profile,
    mainAgent.invalidateHandoff,
    conversation.turnStatus === "running" && conversation.claudeSupervised,
    relayProfile(connection?.routing, mainAgent.selected),
    managedFor(
      providers?.managed,
      mainAgent.selected === "codex"
        ? (modelSelection?.id ??
            threadModel?.id ??
            models.find((model) => model.isDefault)?.id)
        : mainAgent.selected,
    )?.requireApproval,
  );
  const connect = useCallback(
    async (selected?: string, reconnect = false) => {
      try {
        await runner.connect(selected, reconnect);
        return true;
      } catch (error) {
        if (
          error instanceof Error &&
          error.message === "unsupported_protocol_version"
        )
          setFailure("protocolMismatch");
        return false;
      }
    },
    [runner],
  );

  const openSession = useCallback(
    async (selected: string, expectedThread?: string) => {
      if (
        runnerState !== "ready" ||
        isBusy ||
        sendInFlightRef.current ||
        closing.current ||
        workspaceSelectionInFlight.current ||
        restoring.current
      )
        return;
      const knownThread = sessions.find((s) => s.id === selected)?.threadId;
      if (expectedThread && knownThread && expectedThread !== knownThread) {
        setFailure("historyUnavailable");
        return;
      }
      await restore({
        sessionId: selected,
        threadId: expectedThread ?? knownThread,
      });
    },
    [runnerState, isBusy, restore, restoring, sessions],
  );

  const loadTranscriptOlder = useCallback(async () => {
    const current = conversationRef.current;
    const sessionId = current.sessionId;
    const threadId = current.threadId;
    const beforeSeq = current.transcriptBeforeSeq;
    if (
      !sessionId ||
      !threadId ||
      beforeSeq === undefined ||
      current.transcriptComplete ||
      runnerState !== "ready" ||
      restoring.current ||
      workspaceSelectionInFlight.current
    )
      throw new Error("transcript_unavailable");
    const guard = runner.connectionGuard();
    const runnerIdAtStart = runner.instanceId;
    const result = await runner.command({
      type: "session.transcript",
      sessionId,
      threadId,
      beforeSeq,
    });
    const latest = conversationRef.current;
    if (
      !guard() ||
      runner.instanceId !== runnerIdAtStart ||
      latest.sessionId !== sessionId ||
      latest.threadId !== threadId ||
      latest.transcriptBeforeSeq !== beforeSeq ||
      !result.ok ||
      result.sessionId !== sessionId ||
      result.threadId !== threadId ||
      !result.transcript ||
      result.transcript.beforeSeq === beforeSeq
    ) {
      setFailure("historyUnavailable");
      throw new Error("transcript_unavailable");
    }
    dispatch({
      type: "transcript_page",
      mode: "prepend",
      page: result.transcript,
    });
  }, [runner, runnerState, dispatch]);

  const previewSession = useCallback(
    async (targetSessionId: string, targetThreadId: string) => {
      if (runnerState !== "ready" || workspaceSelectionInFlight.current)
        return undefined;
      const guard = runner.connectionGuard();
      const runnerIdAtStart = runner.instanceId;
      try {
        const result = await runner.command({
          type: "session.transcript",
          sessionId: targetSessionId,
          threadId: targetThreadId,
        });
        if (
          !guard() ||
          runner.instanceId !== runnerIdAtStart ||
          !result.ok ||
          result.sessionId !== targetSessionId ||
          result.threadId !== targetThreadId ||
          !result.transcript
        )
          return undefined;
        return sessionReplyPreview(result.transcript);
      } catch {
        return undefined;
      }
    },
    [runner, runnerState],
  );

  useEffect(() => {
    runner.onEvent((event, historical, direct) => {
      dispatch({ type: "runner_event", event, live: !historical, direct });
      if (historical) return;
      void refreshHistoryForLiveEvent(
        event,
        historical,
        refreshSessions,
        runner.connectionGuard(),
        setFailure,
      );
      if (event.type === "runner.exited") {
        invalidate();
        setFailure("codexExited");
        setRunnerState("error");
      }
    });
    runner.onState((state, detail) => {
      if (state === "ready") {
        setRunnerState("ready");
      } else {
        invalidate();
        dispatch({ type: "meter_paused" });
        resetContext();
        setRunnerState(state);
      }
      if (
        state === "error" &&
        (runner.projectSlot || !document.documentElement.dataset.coraxFailure)
      )
        setFailure(
          detail === "workspace_invalid"
            ? "workspaceInvalid"
            : detail === "runner_shutdown_incomplete"
              ? "runnerShutdownIncomplete"
              : detail === "workspace_selection_failed"
                ? "workspaceSelectionFailed"
                : detail === "unsupported_protocol_version"
                  ? "protocolMismatch"
                  : detail === "event_replay_incomplete"
                    ? "historyUnavailable"
                    : "couldNotConnect",
        );
      if (state !== "ready") return;
      setUnassociated(runner.unassociated);
      const providerOnly = runner.providerScopeReady;
      const cold = instance.current !== runner.instanceId;
      resetProviders();
      if (providerOnly) {
        // The application-level provider connection deliberately has no
        // workspace, Codex thread, History, Context, or Memory lifecycle.
        // Clear any stale workspace projection before exposing provider
        // settings, then stop at the provider list read.
        setSessions([]);
        dispatch({ type: "runner_changed" });
        conversationRef.current = initialConversationState;
        instance.current = undefined;
        setRunnerId(undefined);
        setWorkspace(undefined);
        setCodexVersion(undefined);
        resetContext();
        setFailure(runner.retained ? "retainedReceipts" : undefined);
        setWorkspaceFailure(undefined);
        void manageProvider({ type: "provider.manage", action: "list" });
        return;
      }
      if (cold) {
        setSessions([]);
        dispatch({ type: "runner_changed" });
        conversationRef.current = initialConversationState;
      }
      const connectedId = runner.instanceId;
      setRunnerId(connectedId);
      setWorkspace(runner.workspace);
      setCodexVersion(runner.codexVersion);
      setFailure(runner.retained ? "retainedReceipts" : undefined);
      setWorkspaceFailure(undefined);
      void manageProvider({ type: "provider.manage", action: "list" });
      refreshComposerContext();
      const replacement = cold && instance.current !== undefined;
      void restore({ cold, replacement }).then((ready) => {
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
    if (!runner.projectSlot)
      window.addEventListener("corax-startup-failure", startupFailure);
    if (!runner.projectSlot && document.documentElement.dataset.coraxFailure)
      startupFailure();
    else void connect();
    return () => {
      window.removeEventListener("corax-startup-failure", startupFailure);
      invalidate();
      runner.disconnect();
    };
  }, [
    runner,
    connect,
    manageProvider,
    probeProvider,
    resetProviders,
    resetContext,
    refreshComposerContext,
    refreshSessions,
    setSessions,
    restore,
    invalidate,
    // `providerScopeReady` is read from the runner at ready time; the client
    // object itself remains stable and is already a dependency above.
  ]);

  const reconnecting = useRef(false);
  const reconnect = useCallback(() => {
    if (
      workspaceSelectionInFlight.current ||
      closing.current ||
      reconnecting.current ||
      restoring.current
    )
      return;
    reconnecting.current = true;
    dispatch({ type: "clear_error" });
    setFailure(undefined);
    runner.disconnect();
    void connect(undefined, true).finally(() => {
      reconnecting.current = false;
    });
  }, [connect, runner, restoring]);
  const changeScope = useCallback(
    async (withoutProject: boolean): Promise<boolean> => {
      if (
        runner.projectSlot ||
        reconnecting.current ||
        workspaceSelectionInFlight.current ||
        closing.current ||
        restoring.current ||
        sendInFlightRef.current ||
        isBusy
      )
        return false;
      workspaceSelectionInFlight.current = true;
      setWorkspaceSelecting(true);
      setWorkspaceFailure(undefined);
      const clearWorkspace = () => {
        invalidate();
        runner.disconnect();
        instance.current = undefined;
        dispatch({ type: "runner_changed" });
        conversationRef.current = initialConversationState;
        setSessions([]);
        setWorkspace(undefined);
        setUnassociated(false);
        setCodexVersion(undefined);
        resetContext();
        setRunnerId(undefined);
        setFailure(undefined);
        setRunnerState("disconnected");
      };
      try {
        let selected: string | undefined;
        if (withoutProject) await runner.startUnassociatedConversation();
        else selected = selectedWorkspace(await runner.chooseWorkspace());
        clearWorkspace();
        return await connect(selected);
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
    },
    [
      connect,
      runner,
      setSessions,
      invalidate,
      resetProviders,
      resetContext,
      restoring,
      isBusy,
    ],
  );
  const selectWorkspace = useCallback(() => changeScope(false), [changeScope]);
  const startUnassociated = useCallback(() => changeScope(true), [changeScope]);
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

  const createSession = useCallback(async () => {
    const result = await invokeCommand("session.create", {
      type: "session.create",
      historySource: "corax",
    });
    return result?.ok && result.sessionId && result.threadId
      ? { sessionId: result.sessionId, threadId: result.threadId }
      : undefined;
  }, [invokeCommand]);

  const canCompact =
    compactReady &&
    supports(profile, "compact") &&
    !!sessionId &&
    conversation.main === "codex" &&
    !modelSelection;
  const main = mainAgent.selected;
  const local = main === "codex";
  const remoteProvider = local
    ? undefined
    : providers?.providers.find((p) => hasTarget(p, main));
  const queueModel = local
    ? (modelSelection ?? threadModel ?? conversation.lastNativeSelection)
    : main
      ? remoteModelSelection(catalog, main, modelSelection)
      : undefined;
  const queueTarget =
    runnerState === "ready" &&
    !workspaceSelecting &&
    !replaying &&
    !permission.blocked &&
    !!main &&
    (!conversation.main || conversation.main === main) &&
    (local ? profile : !providerBusy && remoteProvider) &&
    queueModel
      ? JSON.stringify([
          scope,
          mainAgent.selected,
          local
            ? profile?.instanceId
            : (permission.nativeProfile?.instanceId ?? remoteProvider?.id),
          remoteProvider?.baseUrl,
          queueModel.id,
          queueModel.effort,
          queueModel.serviceTier,
          permission.forSend(true),
          policy,
          gitBranch,
        ])
      : undefined;
  const currentTarget = useRef(queueTarget);
  useLayoutEffect(() => {
    currentTarget.current = queueTarget;
    return () => {
      currentTarget.current = undefined;
    };
  }, [queueTarget]);
  const dispatchTurn = useCallback(
    async (
      text: string,
      choice: ModelSelection | undefined = modelSelection,
      executor?: string,
      secondExecutor?: string,
      queued?: QueuedMessage,
    ): Promise<string | undefined> => {
      if (organizing.current) return;
      const currentPlanState = conversationRef.current;
      if (
        planLocksComposer(
          currentPlanState.plans?.at(-1),
          currentPlanState.workflows,
          currentPlanState.workflowIssues,
          currentPlanState.facts,
        )
      )
        return;
      const { selection, unavailable } = composerSelection({
        models,
        main: mainAgent.selected,
        continuation: conversation.continuation,
        threadModel,
        choice,
        text,
      });
      const agent = composerAgent(
        text,
        mainAgent.selected,
        supports(profile, "plan"),
        providerBusy ? undefined : providers,
        policy,
        canCompact && !selection,
        !unassociated,
      );
      const remoteSelection =
        mainAgent.selected && mainAgent.selected !== "codex"
          ? remoteModelSelection(catalog, mainAgent.selected, choice)
          : undefined;
      if (
        (queued &&
          (currentTarget.current !== queued.target ||
            agent.route !== "native" ||
            agent.input.intent !== "native" ||
            text.trimStart().startsWith("/"))) ||
        (agent.restricted &&
          (queued?.materials ?? materials.items).length > 0) ||
        (!queued && materials.blocked) ||
        (!queued &&
          materials.items.length &&
          (text.trimStart().startsWith("/") ||
            agent.input.intent !== "native" ||
            agent.route !== "native")) ||
        (agent.ordinaryNative && permission.blocked) ||
        !text.trim() ||
        (!queued && draft && draft !== text) ||
        !mainAgent.selected ||
        !canSubmitAgent(agent, executor, secondExecutor, providers) ||
        unavailable ||
        text.trim() === "/plan" ||
        !workspace ||
        conversation.historyReadOnly ||
        runnerState !== "ready" ||
        isBusy ||
        closing.current ||
        workspaceSelectionInFlight.current ||
        sendInFlightRef.current
      )
        return;
      const requestedPermission = permission.forSend(
        agent.ordinaryNative || (agent.remotePlan && agent.route === "plan"),
      );
      sendInFlightRef.current = true;
      const connected = runner.connectionGuard();
      const current = () =>
        connected() &&
        !workspaceSelectionInFlight.current &&
        !restoring.current &&
        scope ===
          draftScope(
            runner.workspace,
            runner.instanceId,
            conversationRef.current,
          ) &&
        workspace === runner.workspace;
      const unchanged = watchEdits();
      let target;
      try {
        target = await mainAgent.authorize(
          selection,
          !!queued,
          agent.ordinaryNative && !(queued?.materials ?? materials.items).length
            ? requestedPermission
            : undefined,
        );
      } catch (e) {
        if (current()) {
          mainAgent.reset(selection);
          setFailure(failureKey(e instanceof Error ? e.message : undefined));
        }
      }
      if (
        !target ||
        !current() ||
        (queued
          ? currentTarget.current !== queued.target ||
            conversationRef.current.turnStatus !== "completed"
          : !unchanged() || !materials.unchanged())
      ) {
        sendInFlightRef.current = false;
        return;
      }
      const attachments = queued?.materials ?? materials.items;
      const cleanText = text.trim();
      const messageId = queued?.id ?? crypto.randomUUID();
      dispatch({
        type: "send_requested",
        message: { id: messageId, role: "user", text: cleanText },
      });
      if (!queued) {
        setDraft("");
        materials.clear();
      }
      let restoreKey = textOwner(workspace, runnerId, conversation);
      let restoreMaterials = true;
      try {
        const created = sessionId ? undefined : await createSession();
        if (created) restoreKey = textOwner(workspace, runnerId, created);
        const activeSessionId = sessionId ?? created?.sessionId;
        if (
          !activeSessionId ||
          !connected() ||
          workspaceSelectionInFlight.current ||
          restoring.current
        ) {
          if (!queued && unchanged()) refill(text, created);
          return;
        }
        const active = created
          ? draftScope(workspace, runnerId, created)
          : scope;
        if (created && target.main === "codex" && selection)
          setModelSelection(selection, active);
        if (
          (created || requestedPermission) &&
          !permission.bind(activeSessionId)
        ) {
          dispatch({
            type: "command_result",
            commandType: "turn.send",
            result: {
              version: 1,
              kind: "result",
              requestId: messageId,
              ok: false,
              error: {
                code: "capability_unavailable",
                message: "permission unavailable",
              },
            },
          });
          if (!queued && unchanged()) refill(text, created);
          return;
        }
        mainAgent.sending(
          active,
          messageId,
          text,
          queued ? () => false : unchanged,
          selection,
        );
        const result = await invokeCommand("turn.send", {
          type: "turn.send",
          historySource: "corax",
          sessionId: activeSessionId,
          messageId,
          text: cleanText,
          ...(attachments.length ? { materials: attachments } : {}),
          ...target,
          ...(requestedPermission ? { permission: requestedPermission } : {}),
          ...(executor ? { executor } : {}),
          ...(secondExecutor ? { secondExecutor } : {}),
          ...(target.main === "codex" && selection ? { selection } : {}),
          ...(target.main !== "codex" && remoteSelection
            ? { selection: remoteSelection }
            : {}),
        });
        restoreMaterials =
          !!result && !result.ok && !uncertainSend(result.error?.code);
        if (
          restoreMaterials &&
          attachments.length &&
          result?.error?.code === "capability_unavailable"
        )
          setFailure("materialRejected");
        if (result?.ok && target.main === "codex" && selection)
          accepted(selection);
        if (result && !result.ok && !uncertainSend(result.error?.code))
          mainAgent.rejectSend(messageId);
        return result?.ok ? result.turnId : undefined;
      } finally {
        if (!queued && restoreMaterials && restoreKey) {
          if (unchanged()) materials.restore(restoreKey);
          else materials.keep(restoreKey);
        }
        sendInFlightRef.current = false;
      }
    },
    [
      unassociated,
      materials,
      conversation,
      createSession,
      draft,
      setDraft,
      refill,
      watchEdits,
      canCompact,
      permission,
      mainAgent,
      policy,
      profile,
      providers,
      providerBusy,
      invokeCommand,
      isBusy,
      accepted,
      scope,
      runnerId,
      setModelSelection,
      models,
      catalog,
      modelSelection,
      runnerState,
      runner,
      restoring,
      organizing,
      conversation.historyReadOnly,
      conversation.continuation,
      threadModel,
      sessionId,
      workspace,
    ],
  );

  const sendTurn = async (
    text: string,
    choice?: ModelSelection,
    executor?: string,
    secondExecutor?: string,
  ) => {
    await dispatchTurn(text, choice, executor, secondExecutor);
  };
  const call = useDeskClient(runner, scope);
  const workspaceDesk = useDeskClient(
    runner,
    JSON.stringify([workspace, runnerId]),
  );
  const deskHistory = useDeskHistory(
    call,
    sessionId,
    conversation.threadId,
    runnerState === "ready" && !replaying,
    conversation.turnCount * 2 +
      Number(!!conversation.turnTimings.at(-1)?.outcome),
  );
  const outbox = useOutbox({
    history: deskHistory,
    owner: sessionId ? textOwner(workspace, runnerId, conversation) : undefined,
    target: queueTarget,
    model: queueModel,
    policy,
    conversation,
    draft,
    setDraft: edit,
    materials,
    send: (item) =>
      dispatchTurn(item.text, item.model, undefined, undefined, item),
  });
  const stopTurn = useCallback(async (): Promise<void> => {
    const current = conversationRef.current;
    if (
      !canStop ||
      !sessionId ||
      current.sessionId !== sessionId ||
      restoring.current ||
      workspaceSelectionInFlight.current
    )
      return;
    if (running) return runStop.cancel(current);
    if (
      !turnId ||
      current.turnId !== turnId ||
      current.activeRun ||
      stopInFlight.current
    )
      return;
    stopInFlight.current = true;
    await invokeCommand("turn.interrupt", {
      type: "turn.interrupt",
      sessionId,
    });
    stopInFlight.current = false;
  }, [canStop, invokeCommand, sessionId, turnId, running, runStop, restoring]);

  const respondToApproval = useCallback(
    async (approvalId: string, decision: ApprovalDecision): Promise<void> => {
      const state = conversationRef.current;
      const request = state.approvals.find((a) => a.approvalId === approvalId);
      if (
        !sessionId ||
        sessionId !== state.sessionId ||
        turnId !== state.turnId ||
        !request ||
        !offersDecision(request, decision) ||
        approvalsInFlight.current.has(approvalId) ||
        workspaceSelectionInFlight.current ||
        workspace !== runner.workspace ||
        restoring.current ||
        !approvalAvailable(state, request, runnerState === "ready", profile)
      )
        return;
      approvalsInFlight.current.add(approvalId);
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
      } finally {
        approvalsInFlight.current.delete(approvalId);
      }
    },
    [runner, sessionId, turnId, workspace, profile, runnerState, restoring],
  );

  const respondToUserInput = useCallback(
    async (
      inputId: string,
      answers: UserInputAnswers,
    ): Promise<CoraxCommandResultEnvelope> => {
      const state = conversationRef.current;
      const request = state.userInputs.find((item) => item.inputId === inputId);
      const refused = (code: string): CoraxCommandResultEnvelope => ({
        version: 1,
        kind: "result",
        requestId: inputId,
        ok: false,
        error: { code, message: "User input response was not sent" },
      });
      if (
        !sessionId ||
        sessionId !== state.sessionId ||
        !request ||
        request.status !== "pending" ||
        request.turnId !== turnId ||
        state.turnStatus !== "running" ||
        state.historyReadOnly ||
        userInputsInFlight.current.has(inputId) ||
        workspaceSelectionInFlight.current ||
        workspace !== runner.workspace ||
        restoring.current ||
        runnerState !== "ready"
      )
        return refused("user_input_not_available");
      userInputsInFlight.current.add(inputId);
      try {
        return await runner.command({
          type: "user_input.respond",
          sessionId,
          inputId,
          answers,
        });
      } catch {
        return refused("user_input_delivery_unknown");
      } finally {
        userInputsInFlight.current.delete(inputId);
      }
    },
    [runner, sessionId, turnId, workspace, runnerState, restoring],
  );

  const newConversation = useCallback(async (): Promise<boolean> => {
    const threadId = conversation.threadId;
    if (
      workspace !== runner.workspace ||
      runnerId !== runner.instanceId ||
      sessionId !== conversationRef.current.sessionId ||
      threadId !== conversationRef.current.threadId ||
      isBusy ||
      sendInFlightRef.current ||
      closing.current ||
      workspaceSelectionInFlight.current ||
      restoring.current ||
      runnerState !== "ready"
    )
      return false;
    if (
      conversation.historyReadOnly ||
      conversation.continuation === "resume"
    ) {
      runner.clearSelection();
      dispatch({ type: "reset" });
      return true;
    }
    if (sessionId) {
      const local = conversation.continuation === "local";
      if (local && !threadId) {
        setFailure("historyUnavailable");
        return false;
      }
      closing.current = true;
      try {
        const result = await invokeCommand(
          "session.close",
          local && threadId
            ? {
                type: "session.close",
                sessionId,
                historySource: "corax",
                threadId,
              }
            : { type: "session.close", sessionId },
        );
        if (!result?.ok) return false;
        runner.clearSelection();
        return true;
      } finally {
        closing.current = false;
      }
    } else {
      runner.clearSelection();
      dispatch({ type: "reset" });
      return true;
    }
  }, [
    runner,
    workspace,
    runnerId,
    conversation.threadId,
    conversation.historyReadOnly,
    conversation.continuation,
    dispatch,
    runnerState,
    restoring,
    invokeCommand,
    isBusy,
    sessionId,
  ]);

  return {
    profile,
    claudeProfile,
    geminiProfile,
    canCompact,
    policy,
    diagram: async (command: import("@corax/protocol").DiagramCommand) => {
      if (
        command.sessionId !== conversationRef.current.sessionId ||
        runnerState !== "ready"
      )
        throw new Error("session_changed");
      const id = runner.instanceId;
      const result = await runner.command(command);
      if (
        id !== runner.instanceId ||
        command.sessionId !== conversationRef.current.sessionId
      )
        throw new Error("session_changed");
      return result;
    },
    adjust: async (command: import("@corax/protocol").Adjustment) =>
      command.sessionId === sessionId &&
      runnerState === "ready" &&
      !conversation.historyReadOnly &&
      !isBusy &&
      (await runner.command(command)).ok,
    steer: async (command: import("@corax/protocol").SteerCommand) =>
      command.sessionId === sessionId &&
      runnerState === "ready" &&
      !restoring.current &&
      !workspaceSelectionInFlight.current
        ? runStop.steer(conversationRef.current, command)
        : ("denied" as const),
    intervene: async (command: import("@corax/protocol").AttemptCommand) =>
      command.sessionId === sessionId &&
      runnerState === "ready" &&
      !restoring.current &&
      !workspaceSelectionInFlight.current &&
      runStop.intervene(conversationRef.current, command),
    savePolicy: async (
      next: AgentPolicy,
    ): Promise<TranslationKey | undefined> => {
      mainAgent.invalidateHandoff();
      const connected = runner.connectionGuard();
      const result = await runner.command({ type: "policy.set", policy: next });
      if (!connected()) return "notConnected";
      if (!result.ok || !result.policy)
        return result.error?.code === "reporter_unavailable"
          ? "reporterUnavailable"
          : "provider_storage";
      setPolicy(result.policy);
    },
    mainAgent,
    historyRunnerId: runner.instanceId,
    workspaceDesk,
    deskControl: {
      ...deskHistory,
      sessions,
      async excerpt(s) {
        const result = await runner.command({
          type: "session.transcript",
          sessionId: s.id,
          threadId: s.threadId,
        });
        if (
          !result.ok ||
          !result.transcript ||
          result.sessionId !== s.id ||
          result.threadId !== s.threadId
        )
          throw Error("desk_scope");
        const messages = result.transcript.messages
          .filter((m) => !m.incomplete && !m.streaming)
          .slice(-6)
          .map((m) => ({ role: m.role, text: m.text }));
        if (!messages.length) throw Error("desk_limit");
        return JSON.stringify({
          conversation: s.id,
          through: result.transcript.throughSeq,
          messages,
        });
      },
      async fork(message, mode) {
        if (mode !== "branch" && materials.atCapacity)
          return setFailure("materialDraftLimit");
        if (
          !sessionId ||
          !conversation.threadId ||
          !message.firstSeq ||
          forkInFlight.current ||
          replaying ||
          runnerState !== "ready" ||
          workspaceSelectionInFlight.current ||
          isBusy ||
          restoring.current ||
          sendInFlightRef.current ||
          closing.current
        )
          return;
        const current = runner.connectionGuard();
        const thread = conversation.threadId;
        const sameSource = () =>
          current() &&
          conversationRef.current.sessionId === sessionId &&
          conversationRef.current.threadId === thread &&
          !workspaceSelectionInFlight.current &&
          !restoring.current &&
          !sendInFlightRef.current &&
          !closing.current;
        if (!sameSource()) return;
        forkInFlight.current = true;
        try {
          const result = await call({
            kind: "fork",
            anchor: {
              group: sessionId,
              thread,
              message: message.id,
              seq: message.firstSeq,
            },
            mode,
          });
          if (!sameSource()) return;
          if (
            result.group === sessionId ||
            result.thread === thread ||
            (mode !== "branch" && !result.prompt?.trim()) ||
            (mode === "branch" &&
              (result.prompt !== undefined || result.materials !== undefined))
          )
            throw Error("desk_scope");
          if (result.materials) {
            const key = textOwner(workspace, runnerId, {
              sessionId: result.group,
              threadId: result.thread,
            });
            if (key) materials.restore(key, result.materials);
          }
          if (result.prompt)
            refill(result.prompt, {
              sessionId: result.group,
              threadId: result.thread,
            });
          await refreshSessions();
          if (sameSource()) await openSession(result.group, result.thread);
        } catch {
          if (sameSource()) setFailure("deskForkFailed");
        } finally {
          forkInFlight.current = false;
        }
      },
      steer:
        outbox.available &&
        main === "codex" &&
        profile?.runtimeVersion === "0.177.4" &&
        supports(profile, "steer") &&
        sessionId &&
        conversation.threadId &&
        turnId &&
        outbox.canQueue &&
        !materials.items.length &&
        draft.length <= 4096
          ? async () => {
              const unchanged = watchEdits();
              try {
                const result = await call({
                  kind: "steer",
                  group: sessionId,
                  thread: conversation.threadId!,
                  turn: turnId,
                  instance: profile.instanceId,
                  text: draft,
                  id: crypto.randomUUID(),
                });
                if (result.status === "accepted") {
                  if (unchanged()) setDraft("");
                } else setFailure("deskSteerFailed");
                deskHistory.reload();
              } catch {
                setFailure("deskSteerFailed");
              }
            }
          : undefined,
    } satisfies Omit<DeskControl, "review">,
    workbenchCommand: (command: import("@corax/protocol").ContinuityCommand) =>
      runner.command(command),
    reloadConversation: async (
      id: string,
      current: () => boolean,
      title?: string,
    ) => {
      const connected = runner.connectionGuard();
      const list = await refreshSessions();
      if (
        current() &&
        connected() &&
        workspace === runner.workspace &&
        sessionId === conversationRef.current.sessionId &&
        !closing.current &&
        !sendInFlightRef.current &&
        !restoring.current &&
        !workspaceSelectionInFlight.current
      ) {
        if (conversation.threadId !== conversationRef.current.threadId)
          throw new Error("history_unavailable");
        await restore(reloadTarget(id, title, list, sessions, conversation));
      }
    },
    providers,
    providerDiscovery,
    providerBusy,
    providerError,
    manageProvider,
    probeProvider,
    requestAgentAuth,
    manageChannel,
    loadNativeModels,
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
        const connected = runner.connectionGuard();
        const unchanged = watchEdits();
        const request = latestUserRequest(conversationRef.current.messages);
        const result = await runner.command({
          type: "plan.review",
          sessionId,
          decision,
          hash: view.revision.hash,
          revisionId: view.revision.revisionId,
        });
        if (
          !connected() ||
          conversationRef.current.sessionId !== sessionId ||
          workspaceSelectionInFlight.current ||
          restoring.current
        )
          return false;
        const latest = conversationRef.current.plans?.at(-1);
        if (
          result.ok &&
          decision === "revision_requested" &&
          !draft &&
          unchanged() &&
          latest?.revision.revisionId === view.revision.revisionId &&
          latest.revision.hash === view.revision.hash &&
          (!latest.review || latest.review.decision === decision)
        ) {
          setDraft((before) => before || planRevisionDraft(request));
        }
        return result.ok;
      } catch {
        return false;
      }
    },
    extension,
    memory: async (input: import("@corax/protocol").MemoryCommand) => {
      const current = runner.connectionGuard();
      if (
        runnerState !== "ready" ||
        workspaceSelectionInFlight.current ||
        sessionId !== conversationRef.current.sessionId ||
        workspace !== runner.workspace ||
        (!input.native && !input.executor)
      )
        throw new Error("memory_refused");
      const result = await runner.command({
        ...input,
        ...(sessionId ? { sessionId } : {}),
      });
      if (
        !current() ||
        sessionId !== conversationRef.current.sessionId ||
        !result.ok ||
        !result.memories
      )
        throw new Error("memory_refused");
      return result.memories;
    },
    storage,
    backupHistory: async () => {
      const result = await runner.command({ type: "history.backup" });
      if (!result.ok || !result.backupName) throw new Error("backup_failed");
      return result.backupName;
    },
    runnerState,
    replaying,
    failure,
    workspaceFailure,
    workspaceSelecting,
    providerRunnerReady: runnerState === "ready" && runner.providerScopeReady,
    dismissFailure: () => {
      setFailure(undefined);
      setWorkspaceFailure(undefined);
    },
    workspace: unassociated ? undefined : workspace,
    historyScope: workspace,
    gitBranch,
    models,
    catalog,
    threadModel,
    runtimeStatus,
    controlResource,
    modelSelection,
    setModelSelection: (next?: ModelSelection) => {
      const change = composerBinding({
        conversation,
        providers: providerBusy ? undefined : providers,
        models: catalog,
        main: mainAgent.selected,
        threadModel,
        choice: modelSelection,
        text: draft,
      }).change(next);
      if (!change) return;
      mainAgent.choose(change.target, change.native);
    },
    codexVersion,
    conversation: runStop.view,
    resume,
    sessions,
    sessionPage,
    loadMoreSessions,
    previewSession,
    searchMessages,
    renameSession,
    library,
    sessionTitlesSupported,
    dispatch,
    isBusy,
    canStop,
    draft,
    setDraft: edit,
    materials,
    outbox,
    onExecutorChange: mainAgent.invalidateHandoff,
    chatPermission: permission.control,
    retryTurn: async (failedId: string) => {
      const current = conversationRef.current;
      const last = current.turnTimings.at(-1);
      const source = last?.retry;
      const original = current.messages.find(
        (m) => m.role === "user" && !m.imported && m.id === source?.messageId,
      );
      if (
        !source ||
        !original ||
        !sessionId ||
        sessionId !== current.sessionId ||
        last?.turnId !== failedId ||
        original.delivery ||
        replaying ||
        planLocksComposer(
          current.plans?.at(-1),
          current.workflows,
          current.workflowIssues,
          current.facts,
        ) ||
        last.requestMessageId !== source.messageId ||
        current.turnStatus !== "failed" ||
        current.historyReadOnly ||
        isBusy ||
        runnerState !== "ready" ||
        restoring.current ||
        workspaceSelectionInFlight.current ||
        closing.current ||
        sendInFlightRef.current
      )
        return;
      sendInFlightRef.current = true;
      const connected = runner.connectionGuard();
      try {
        const result = await runner.command({
          type: "turn.send",
          historySource: "corax",
          sessionId,
          main: source.main,
          messageId: crypto.randomUUID(),
          text: original.text,
          retryOf: failedId,
        });
        if (
          !result.ok &&
          connected() &&
          sessionId === conversationRef.current.sessionId
        )
          setFailure(failureKey(result.error?.code));
      } catch {
        if (connected() && sessionId === conversationRef.current.sessionId)
          setFailure("sendUnknown");
      } finally {
        sendInFlightRef.current = false;
      }
    },
    sendTurn,
    openSession,
    loadTranscriptOlder,
    respondToApproval,
    respondToUserInput,
    stopTurn,
    reconnect,
    selectWorkspace,
    startUnassociated,
    unassociated,
    newConversation,
  };
}
