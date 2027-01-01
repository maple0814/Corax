import { approvedTree } from "../workbench/approved-tree.js";
import { sessionTarget } from "./handoff.js";
import { localCatalogs } from "../providers/local-catalogs.js";
import { Workbench } from "../workbench/service.js";
import { claudeRuntime } from "../claude/runtime.js";
import { geminiRuntime } from "../gemini/runtime.js";
import { dispatchGuard, nativeSelection } from "./resume-binding.js";
import { compactNotification, compactSelection } from "./native-compact.js";
import { Diagrams } from "./diagram-service.js";
import {
  classifyModelAgent,
  isDiagramCommand,
  type DiagramCommand,
} from "@corax/protocol";
import { AgentObserver } from "./agent-observer.js";
import { matchesRootTurn } from "../codex/child-lineage.js";
import { Continuity } from "./continuity.js";
import { startRequest } from "./turn-admission.js";
import { localPlanReview } from "./local-plan-review.js";
import { newLocalConversation } from "./local-conversation.js";
import { checkLocalClose } from "./local-close.js";
import { handoffOffer, readHandoff } from "./handoff.js";
import { mainBinding, matchesNativePlanner } from "../orchestration/policy.js";
import type { AgentPolicy, PlanRevision } from "@corax/protocol";
import { isContinuityCommand, type ContinuityCommand } from "@corax/protocol";
import { Providers } from "../providers/service.js";
import { codexProfile } from "../codex/profile.js";
import { Assessments } from "../orchestration/assessment.js";
import { reporterAvailable } from "../orchestration/independent-reporter.js";
import { Extensions } from "../extensions/service.js";
import { Memories } from "../memory/service.js";
import { isMemoryCommand } from "@corax/protocol";
import { Execution } from "../orchestration/execution.js";
import { registry } from "../harness/registry.js";
import { Planner } from "../orchestration/planner.js";
import { randomUUID } from "node:crypto";
import { createContextSnapshot } from "../context/context-snapshot.js";
import {
  CodexRpcError,
  extractRecord,
  extractString,
  type CodexAppServerPort,
  type CodexNotification,
  type CodexServerRequest,
} from "../codex/app-server.js";
import { redactSensitiveText } from "../security/redaction.js";
import type { CoraxCommand, ModelOption } from "../protocol/envelope.js";
import { readGitBranch } from "../workspace/git-branch.js";
import { HistoryService } from "./history-service.js";
import {
  commandUnavailable,
  type RunnerStateReader,
} from "./runner-availability.js";
import { TurnService } from "./turn-service.js";
import type { Session, SessionEventSink } from "./session-state.js";
import { ApprovalService } from "./approval-service.js";
import { StartingApprovalRequests } from "./starting-approval-requests.js";
import { UserInputService } from "./user-input-service.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import { inspectStorage } from "./storage-service.js";

function resultError(
  code: string,
  message: string,
): { ok: false; error: { code: string; message: string } } {
  return { ok: false, error: { code, message } };
}

export class SessionService {
  private readonly sessions = new Map<string, Session>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly desk: Workbench;
  private readonly history: HistoryService;
  private readonly diagrams: Diagrams;
  private readonly continuity: Continuity;
  private readonly extensions: Extensions;
  private readonly memories: Memories;
  private readonly planner: Planner;
  private readonly execution: Execution;
  private readonly observer: AgentObserver;
  private readonly assessments: Assessments;
  private readonly providers: Providers;
  private readonly turns: TurnService;
  private readonly approvals: ApprovalService;
  private readonly userInputs: UserInputService;
  private readonly startingApprovals: StartingApprovalRequests;
  private creating = false;
  private draining = false;
  private catalog?: Promise<ModelOption[]>;
  private reloadCatalog = false;
  private models: ModelOption[] = [];
  private defaultModel(session?: Session) {
    if (
      this.codex.threadModel &&
      (session?.historySource !== "corax" || session.localCarrier)
    )
      return session
        ? this.codex.threadModel(session.nativeId ?? session.threadId)
        : undefined;
    return (this.models.find((m) => m.isDefault) ?? this.models[0])?.id;
  }
  private knownExecutor(selected?: string, session?: Session) {
    if (!selected) return true;
    if (selected.startsWith("remote:"))
      return !!this.providers.resolve(selected);
    return selected === "api:deepseek"
      ? false
      : selected === this.defaultModel(session) ||
          this.models.some((m) => m.id === selected);
  }
  private memoryModel(executor?: string, session?: Session) {
    if (executor?.startsWith("remote:")) return executor;
    if (executor === "api:deepseek") return "api:deepseek-v4-pro";
    const model = executor ?? this.defaultModel(session);
    return model ? `codex:${model}` : "";
  }

  private async listModels() {
    try {
      this.catalog ??= this.codex.listModels();
      this.models = await this.catalog;
      if (this.models.length) {
        this.reloadCatalog = false;
        return {
          ok: true,
          models: this.models,
          apiEnabled: false,
        };
      }
    } catch {
      // The catalog is optional. Do not expose provider diagnostics to the UI.
    }
    this.catalog = undefined;
    return resultError("models_unavailable", "Model catalog unavailable");
  }

  private cacheStats() {
    const diagrams = this.diagrams.cacheStats();
    const bytes = this.models.length
      ? Buffer.byteLength(JSON.stringify(this.models))
      : 0;
    return {
      entries: Number(bytes > 0) + diagrams.entries,
      bytes: bytes + diagrams.bytes,
    };
  }

  private storageInfo() {
    if (!this.store?.path)
      return resultError("storage_unavailable", "Storage unavailable");
    return {
      ok: true,
      storage: inspectStorage(
        this.store.path,
        this.settingsHistoryPath ?? this.store.path,
        {
          ...this.cacheStats(),
          clearable: this.state() === "ready",
        },
        this.providerSettingsPath,
      ),
    };
  }

  private clearRuntimeCache() {
    // A pending catalogue read or an active task may still be using these models.
    if (
      (this.catalog && !this.models.length) ||
      this.queues.size ||
      this.creating ||
      [...this.sessions.values()].some(
        (session) => session.activeTurnId || this.execution.busy(session.id),
      )
    )
      return resultError("storage_busy", "Cache in use");
    const stats = this.cacheStats();
    this.reloadCatalog ||= this.models.length > 0;
    this.catalog = undefined;
    this.models = [];
    this.diagrams.release();
    return { ok: true, storageClear: { scope: "runtime_cache", ...stats } };
  }

  restoreChannels() {
    this.providers.restoreChannels();
  }
  stopTools() {
    return this.desk.stop();
  }
  async drain(timeoutMs: number): Promise<void> {
    this.draining = true;
    this.providers.stop();
    await this.assessments.stop();
    await this.extensions.drain();
    await this.execution.stop();
    const deadline = Date.now() + timeoutMs;
    const attempted = new Set<string>();
    let interruptFailed = false;
    while (Date.now() < deadline) {
      const active = [...this.sessions.values()].filter(
        (session) =>
          session.activeTurnId ||
          session.status === "starting" ||
          session.status === "start_unknown",
      );
      if (!active.length && !this.creating)
        return this.providers.drainSessions();
      for (const session of active) {
        if (
          session.activeTurnId &&
          (session.status === "running" ||
            session.status === "interrupt_requested") &&
          !attempted.has(session.activeTurnId)
        ) {
          attempted.add(session.activeTurnId);
          const approvalCancelled = this.approvals.cancelPendingForTurn(
            session,
            session.activeTurnId,
          );
          // providers.stop() already cancelled API requests. Let runApi record
          // the transport failure without synthesizing a user interruption.
          if (
            approvalCancelled !== "cancelled" &&
            !this.turns.isRemote(session)
          ) {
            void this.turns.interrupt(session).catch(() => {
              interruptFailed = true;
            });
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
      if (interruptFailed) throw new Error("runner_drain_failed");
    }
  }

  dispose(): void {
    void this.stopTools().catch(() => {});
    this.draining = true;
    this.diagrams.release();
    this.startingApprovals.clear();
    for (const session of this.sessions.values()) this.turns.release(session);
    this.assessments.dispose();
    this.extensions.close();
    this.providers.close();
    this.memories.close();
    this.approvals.dispose();
    this.userInputs.dispose();
  }

  constructor(
    private readonly codex: CodexAppServerPort,
    private readonly workspace: string,
    private readonly emit: SessionEventSink,
    private readonly state: RunnerStateReader,
    private readonly store?: PersistenceStore,
    providers?: Providers,
    private readonly settingsHistoryPath?: string,
    private readonly providerSettingsPath?: string,
    private readonly assets?: import("./runner-assets.js").RunnerAssetRegistry,
    private readonly unassociated = false,
  ) {
    this.desk = new Workbench(
      workspace,
      store,
      emit,
      codex,
      this.sessions,
      (id) => this.execution.busy(id),
      () =>
        this.approvals.hasOpenDecision() || this.userInputs.hasOpenDecision(),
      assets,
      unassociated,
      (request) => this.providers.assist(request),
    );
    this.providers =
      providers ??
      new Providers(
        settingsHistoryPath ?? store?.path,
        undefined,
        undefined,
        providerSettingsPath,
        async () => {
          const identity = codex.identity;
          if (!identity) return localCatalogs([], workspace);
          const models = (await codex.listModels().catch(() => [])).map(
            (model) => model.id,
          );
          return localCatalogs(
            [
              {
                id: "codex",
                name: "Codex",
                executable: identity.executable,
                version: identity.version,
                models,
                modelAgents: Object.fromEntries(
                  models.map((id) => [id, classifyModelAgent(id)]),
                ),
              },
            ],
            workspace,
          );
        },
      );
    this.providers.attachWorkspace({ workspace, assets, unassociated });
    this.extensions = new Extensions(settingsHistoryPath ?? store?.path);
    this.memories = new Memories(store, workspace, settingsHistoryPath);
    this.continuity = new Continuity(
      workspace,
      codex,
      this.sessions,
      emit,
      store,
    );
    this.history = new HistoryService(workspace, this.sessions, codex, store);
    const bindings = (
      selected?: string,
      session?: Session,
      policy?: AgentPolicy,
      revision?: PlanRevision,
      secondExecutor?: string,
    ) => {
      if (session && policy) {
        const main = session.turnAgent?.main ?? "codex";
        if (
          main === "codex"
            ? codex.identity?.version !== "0.177.4" ||
              session.providerInstance !== codexProfile(codex).instanceId ||
              !dispatchGuard(codex, session, store?.bindings)() ||
              !matchesNativePlanner(session, codex, revision)
            : !this.providers.resolve(main)
        )
          return [];
      }
      // Rebuild only recorded roles during review/run. An edited revision may
      // retain custom2 but no longer have a step for the first worker.
      const second =
        revision?.executors?.find((p) => p.id === "custom2")?.ref ??
        secondExecutor;
      const secondOnly =
        !!second &&
        !!revision &&
        !revision.executors?.some((p) => p.id === "custom");
      const workers = registry(
        workspace,
        codex,
        selected ?? this.defaultModel(session) ?? "",
        this.providers,
        second,
        approvedTree(workspace, assets),
      ).filter(
        (b) =>
          b.profile.id === "checksum" ||
          (b.profile.id === "custom2" &&
            !!second &&
            this.knownExecutor(second, session)) ||
          (!secondOnly &&
            b.profile.id ===
              (selected?.startsWith("remote:")
                ? "custom"
                : selected === "api:deepseek"
                  ? "deepseek"
                  : "codex") &&
            this.knownExecutor(selected, session)),
      );
      const main =
        session && policy
          ? mainBinding(
              session,
              codex,
              this.providers,
              workers.find((b) => b.profile.id !== "checksum")?.profile,
              policy,
              revision,
            )
          : undefined;
      return this.providers.bindAgents(
        main ? [...workers, main] : workers,
        session?.turnAgent?.main,
      );
    };
    this.observer = new AgentObserver(this.sessions, emit);
    this.assessments = new Assessments(
      codex,
      this.observer.publish,
      (ref, prompt, signal) => this.providers.generate(ref, prompt, signal),
    );
    this.diagrams = new Diagrams(workspace, emit, store, (id) =>
      this.sessions.has(id),
    );
    this.approvals = new ApprovalService(codex, emit, { store });
    this.userInputs = new UserInputService(codex, emit, () => this.draining);
    this.startingApprovals = new StartingApprovalRequests(
      codex,
      (session, request) => this.approvals.handleRequest(session, request),
    );
    this.execution = new Execution(
      store,
      this.observer.publish,
      bindings,
      (session, view, graph) => {
        if (view.policy)
          this.diagrams.command({
            type: "diagram.generate",
            sessionId: session.id,
            basis: graph.runId,
            files: [],
          });
        this.assessments.review(
          session,
          view,
          graph,
          store?.steeringHistory?.(session.id, graph.runId),
        );
      },
    );
    this.planner = new Planner(
      workspace,
      store,
      this.observer.publish,
      (...args) => bindings(...args).map((b) => b.profile),
      (session, { hash, revisionId }) => {
        if (
          this.draining ||
          this.sessions.get(session.id) !== session ||
          this.execution.busy(session.id)
        )
          return;
        const scope = { sessionId: session.id, revisionId, hash };
        if (
          this.planner.review(
            session,
            { ...scope, type: "plan.review", decision: "approved" },
            "policy_auto",
          ).ok
        )
          this.execution.command(session, { ...scope, type: "run.start" });
      },
    );
    this.turns = new TurnService(
      codex,
      this.publishTurn,
      state,
      (id, session) =>
        store?.bindings?.hasTurn(
          id,
          session.id,
          session.nativeId ?? session.threadId,
        ) ?? false,
      (notification) => this.handleNotification(notification),
      (session, turnId) => this.startingApprovals.confirm(session, turnId),
    );
  }

  private readonly publishTurn: SessionEventSink = (
    type,
    session,
    payload,
    ids,
  ) => {
    this.planner.publish(type, session, payload, ids);
    if (!this.unassociated && type === "turn.starting")
      this.desk.repository.capture(session.id);
    if (
      (type === "turn.completed" ||
        type === "turn.failed" ||
        type === "turn.interrupted") &&
      ids?.turnId
    ) {
      if (!this.unassociated)
        this.desk.repository.capture(session.id, ids.turnId);
      this.userInputs.settleTurn(session.id, ids.turnId);
      if (
        !this.unassociated &&
        this.store &&
        this.sessions.get(session.id)?.reportMode === "changes"
      )
        this.diagrams.command(
          {
            type: "diagram.generate",
            sessionId: session.id,
            basis: ids.turnId,
            files: [],
          },
          true,
        );
      this.continuity.releaseTextTurn(session.id, ids.turnId);
    }
  };

  async execute(command: CoraxCommand): Promise<Record<string, unknown>> {
    const unavailable = commandUnavailable(this.state(), command.type);
    if (unavailable) return unavailable;
    if (
      this.unassociated &&
      (command.type === "workspace.status" ||
        command.type === "run.start" ||
        command.type.startsWith("plan.") ||
        command.type === "attempt.retry" ||
        command.type === "diagram.generate")
    )
      return resultError("capability_unavailable", "Project required");
    // Sends refresh at admission, after checking for an existing receipt.
    if (
      this.reloadCatalog &&
      (isMemoryCommand(command) ||
        command.type.startsWith("plan.") ||
        command.type === "run.start" ||
        command.type === "attempt.retry")
    ) {
      await this.listModels();
      const blocked = commandUnavailable(this.state(), command.type);
      if (blocked) return blocked;
    }
    if (command.type === "desk.action")
      return this.desk.execute(command.request);
    if (isDiagramCommand(command)) return this.diagrams.command(command);
    if (command.type === "agent.profile")
      return {
        ok: true,
        profile: codexProfile(this.codex),
        claudeProfile:
          process.platform === "darwin" ? claudeRuntime()?.profile : undefined,
        geminiProfile:
          process.platform === "darwin" ? geminiRuntime()?.profile : undefined,
      };
    if (command.type === "policy.set" && command.policy.reporter) {
      if (!this.models.length) await this.listModels();
      const blocked = commandUnavailable(this.state(), command.type);
      if (blocked) return blocked;
      if (!reporterAvailable(this.codex, command.policy.reporter, this.models))
        return resultError("reporter_unavailable", "Reporter unavailable");
    }
    if (command.type === "policy.get" || command.type === "policy.set")
      return {
        ok: true,
        policy: this.providers.policy(
          command.type === "policy.set" ? command.policy : undefined,
        ),
      };
    if (command.type === "agent.handoff") {
      if (
        !this.store ||
        (command.target !== "codex" && !this.providers.resolve(command.target))
      )
        return resultError("model_not_available", "Agent unavailable");
      const current = this.sessions.get(command.sessionId);
      if (current?.activeTurnId || this.execution.busy(command.sessionId))
        return resultError("turn_active", "Agent busy");
      const { preview, failure } = readHandoff(
        this.store,
        this.workspace,
        command.sessionId,
        command.target,
        command.historySource,
        current,
        current && command.continuation
          ? sessionTarget(
              current,
              command.target,
              command.continuation,
              this.providers,
            ).continuation
          : undefined,
      );
      if (!preview) return resultError(failure, "Handoff unavailable");
      return {
        ok: true,
        sessionId: command.sessionId,
        ...handoffOffer(preview),
      };
    }
    if (isContinuityCommand(command))
      return this.serialize(
        "sessionId" in command ? command.sessionId : "native-import",
        () => this.continuity.command(command),
      );
    if (command.type === "agent.auth")
      return resultError(
        "capability_unavailable",
        "Agent authentication is unavailable",
      );
    if (command.type === "channel.manage")
      return this.providers.manageChannels(command);
    if (command.type === "provider.manage") {
      if (
        (command.action === "roles" || command.action === "managed") &&
        !this.models.length
      )
        await this.listModels();
      return this.providers.command(command, (id) => this.knownExecutor(id));
    }
    if (command.type === "report.export") {
      try {
        if (this.store?.exportReport)
          return {
            ok: true,
            reportName: this.store.exportReport(
              command.sessionId,
              command.runId,
            ),
          };
      } catch {
        /* no raw file paths */
      }
      return resultError("report_failed", "Report unavailable");
    }
    if (command.type === "extension.manage")
      return { ok: true, extension: await this.extensions.manage(command) };
    if (isMemoryCommand(command)) {
      if (
        this.unassociated &&
        (command.type === "memory.extract" ||
          (command.type === "memory.propose" &&
            command.scope !== "workspace" &&
            command.scope !== "execution"))
      )
        return resultError("memory_refused", "Memory scope unavailable");
      const session = command.sessionId
        ? this.sessions.get(command.sessionId)
        : undefined;
      // Only legacy management commands inherit the saved Exec role. A native
      // lookup without a live binding still permits non-model memory scopes.
      if (command.native) {
        const model =
          session && nativeSelection(this.codex, session, this.store?.bindings);
        return this.memories.command(
          command,
          model ? `codex:${model.id}` : "",
          command.sessionId,
        );
      }
      const selected =
        command.executor ??
        (this.store ? this.providers.settings().exec || undefined : undefined);
      if (!this.knownExecutor(selected, session))
        return resultError("model_not_available", "Unknown executor");
      return this.memories.command(
        command,
        this.memoryModel(selected, session),
        command.sessionId,
      );
    }
    if (command.type === "history.backup") {
      try {
        if (this.store?.backup)
          return { ok: true, backupName: this.store.backup() };
      } catch {
        /* Only a stable error crosses the local bridge. */
      }
      return resultError("backup_failed", "History backup failed");
    }
    if (command.type === "storage.info") return this.storageInfo();
    if (command.type === "storage.clear") return this.clearRuntimeCache();
    if (command.type === "workspace.status")
      return { ok: true, gitBranch: await readGitBranch(this.workspace) };
    if (command.type === "models.list") return this.listModels();
    if (
      command.type === "session.search" ||
      command.type === "session.transcript" ||
      command.type === "session.list" ||
      command.type === "session.open" ||
      command.type === "session.replay" ||
      command.type === "session.rename"
    )
      return this.history.execute(command);
    if (command.type === "session.create") {
      if (this.sessions.size >= 32)
        return resultError(
          "session_limit",
          "Close a session before creating another",
        );
      if (this.creating)
        return resultError("session_creating", "A session is being created");
      this.creating = true;
      try {
        if (command.historySource === "corax") {
          if (!this.store)
            return resultError(
              "persistence_unavailable",
              "Local history unavailable",
            );
          const session = newLocalConversation(this.workspace, this.store);
          this.emit("session.started", session, {
            workspace: session.workspace,
            contextSnapshot: session.contextSnapshot,
            historySource: "corax",
          });
          this.sessions.set(session.id, session);
          return {
            ok: true,
            sessionId: session.id,
            threadId: session.threadId,
          };
        }
        return await this.create();
      } finally {
        this.creating = false;
      }
    }

    if (command.type === "attempt.steer") {
      // Serialize validation and sending, not the remote acknowledgment. A
      // stop or retry must be able to close the attempt while the RPC waits.
      const { reply } = await this.serialize(command.sessionId, async () => ({
        reply: this.executeSession(command),
      }));
      return reply;
    }
    return await this.serialize(command.sessionId, async () => {
      const run = (reserve?: () => void) =>
        this.executeSession(command, reserve);
      return command.type === "turn.send"
        ? this.continuity.send(command, run, () => this.providers.policy())
        : run();
    });
  }

  receivedTurn(command: Extract<CoraxCommand, { type: "turn.send" }>) {
    return this.continuity.received(command);
  }

  private async executeSession(
    command: Exclude<
      Extract<CoraxCommand, { sessionId: string }>,
      ContinuityCommand | DiagramCommand
    >,
    reserve?: () => void,
  ): Promise<Record<string, unknown>> {
    const blocked = commandUnavailable(this.state(), command.type);
    if (blocked) return blocked;
    const session = this.sessions.get(command.sessionId);
    if (
      !session &&
      command.type === "plan.review" &&
      this.sessions.size < 32 &&
      !this.execution.busy(command.sessionId)
    ) {
      const restored = localPlanReview(this.workspace, this.store, command);
      if (!restored) return resultError("stale_review", "Plan review refused");
      const result = this.planner.review(restored, command);
      if (result.ok) this.sessions.set(restored.id, restored);
      return result;
    }
    const localClose =
      command.type === "session.close" && command.historySource === "corax";
    if (localClose) {
      const result = checkLocalClose(
        command,
        this.workspace,
        this.store,
        session,
        this.execution.busy(command.sessionId),
      );
      if (result) return result;
    }
    if (!session)
      return resultError("session_not_found", "Corax session not found");
    if (
      session.detachedBinding &&
      command.type !== "turn.send" &&
      command.type !== "turn.interrupt" &&
      command.type !== "session.status" &&
      !(command.type === "approval.respond" && !!session.turnAgent?.runtime)
    )
      return resultError("turn_active", "Text turn in progress");
    if (command.type === "attempt.steer")
      return this.execution.steer(session, command);
    if (
      command.type === "run.start" ||
      command.type === "run.cancel" ||
      command.type === "attempt.stop" ||
      command.type === "attempt.retry"
    )
      return this.execution.command(session, command);
    if (this.execution.busy(session.id) && command.type !== "session.status")
      return resultError("run_active", "Run is active");
    if (command.type === "runtime.control") {
      if (
        command.threadId !== session.threadId ||
        session.status !== "idle" ||
        session.activeTurnId ||
        this.assessments.taskCount(session.id) ||
        this.observer.childCount(session.id)
      )
        return resultError("binding_changed", "Resource busy");
      try {
        if (
          this.extensions.resource(session.id)?.generation ===
          command.generation
        )
          await this.extensions.control(
            session.id,
            command.generation,
            command.action === "restart",
          );
        else if (command.action === "release")
          await this.providers.releaseIdle(session.id, command.generation);
        else throw Error("binding_changed");
        return { ok: true, sessionId: session.id, threadId: session.threadId };
      } catch {
        return resultError("binding_changed", "Resource changed");
      }
    }
    if (command.type === "plan.adjust")
      return this.planner.adjust(session, command);
    if (command.type === "plan.review")
      return this.planner.review(session, command);
    if (command.type === "turn.send") {
      try {
        return await startRequest(
          {
            codex: this.codex,
            models: () => this.models,
            reloadCatalog: this.reloadCatalog,
            listModels: () => this.listModels(),
            defaultModel: () => this.defaultModel(session),
            knownExecutor: (model) => this.knownExecutor(model, session),
            memoryModel: (model) => this.memoryModel(model, session),
            assets: this.assets,
            approvals: this.approvals,
            turns: this.turns,
            planner: this.planner,
            extensions: this.extensions,
            providers: this.providers,
            store: this.store,
            memories: this.memories,
            unassociated: this.unassociated,
            state: this.state,
          },
          session,
          command,
          reserve,
        );
      } finally {
        this.startingApprovals.rejectSession(session.id);
      }
    }
    if (command.type === "approval.respond")
      return this.approvals.respond(
        session,
        command.approvalId,
        command.decision,
      );
    if (command.type === "user_input.respond")
      return this.userInputs.respond(session, command.inputId, command.answers);
    if (command.type === "turn.interrupt") {
      if (session.turnAgent?.runtime === "codex-relay")
        return this.turns.interrupt(session);
      const cancellation =
        session.activeTurnId &&
        this.approvals.cancelPendingForTurn(session, session.activeTurnId);
      if (cancellation === "failed")
        return resultError("interrupt_failed", "Approval cancellation failed");
      if (cancellation === "cancelled")
        return {
          ok: true,
          sessionId: session.id,
          turnId: session.activeTurnId,
        };
      return this.turns.interrupt(session);
    }
    if (command.type === "session.status") {
      const model =
        this.state() === "ready" &&
        nativeSelection(this.codex, session, this.store?.bindings);
      const extensions = this.extensions.runtimeStatus(session.id);
      const providers = this.providers.sessionStatus(session.id);
      const resources = {
        backgroundTasks:
          this.execution.taskCount(session.id) +
          this.assessments.taskCount(session.id),
        nativeSessions: providers.nativeSessions,
        mcpSessions: extensions.mcpSessions,
        childAgents: this.observer.childCount(session.id),
        approvals: this.approvals.pendingCount(session.id),
        userInputs: this.userInputs.pendingCount(session.id),
      };
      const details = [
        this.extensions.resource(session.id),
        this.execution.resource(session.id),
        ...this.providers.resources(session.id),
        ...this.assessments.resources(session.id),
        ...this.observer.resources(session.id),
      ]
        .filter((item) => !!item)
        .slice(0, 256);
      const blocked =
        extensions.blocked ||
        providers.blocked ||
        details.some((item) => item.state === "blocked");
      return {
        ok: true,
        sessionId: session.id,
        threadId: session.threadId,
        status: session.status,
        workspace: session.workspace,
        runtime: {
          version: 1,
          ...resources,
          ...(details.length ? { resources: details } : {}),
          reclaim: blocked
            ? "blocked"
            : Object.values(resources).some(Boolean)
              ? "deferred"
              : "ready",
        },
        ...(model ? { nativeSelection: model } : {}),
        ...(model &&
        !this.execution.busy(session.id) &&
        compactSelection(this.codex, session, this.store?.bindings)
          ? { compactReady: true }
          : {}),
      };
    }
    if (session.status === "start_unknown" || session.status === "starting") {
      return resultError(
        "turn_state_unknown",
        "Codex turn state is not confirmed; the session cannot be closed safely",
      );
    }
    if (session.activeTurnId) {
      return resultError(
        "turn_active",
        "A running turn must reach a terminal state before the session can close",
      );
    }
    await this.providers.releaseSession(session.id);
    await this.assessments.stop(session.id);
    await this.extensions.disconnect(session.id);
    session.status = "closed";
    this.turns.release(session);
    this.approvals.clearForSession(session.id);
    this.userInputs.clearForSession(session.id);
    this.observer.publish("session.status", session, { status: "closed" });
    this.diagrams.release(session.id);
    this.sessions.delete(session.id);
    return {
      ok: true,
      sessionId: session.id,
      ...(localClose ? { threadId: session.threadId } : {}),
    };
  }

  handleNotification(notification: CodexNotification): void {
    const { params } = notification;
    // Reject conflicting aliases before settling approvals or changing the active turn.
    for (const key of ["thread", "turn", "item"]) {
      const flat = params[`${key}Id`];
      const nested = extractRecord(params, key)?.id;
      if (flat !== undefined && nested !== undefined && flat !== nested) return;
    }
    const threadId =
      extractString(notification.params, ["threadId"]) ??
      extractString(extractRecord(notification.params, "thread"), ["id"]);
    const session = [...this.sessions.values()].find(
      (candidate) =>
        !candidate.detachedBinding &&
        (candidate.nativeId ?? candidate.threadId) === threadId,
    );
    // Only directly owned threads are roots. Check before compact buffering,
    // proposal collection and approval settlement, even while starting.
    const notificationTurnId =
      extractString(params, ["turnId"]) ??
      extractString(extractRecord(params, "turn"), ["id"]);
    if (session && !matchesRootTurn(params.turn, notificationTurnId)) return;
    if (
      session?.compaction &&
      (this.turns.bufferCompact(session, notification) ||
        !compactNotification(session, notification, (n) =>
          this.observer.accept(n),
        ))
    )
      return;
    if (
      this.codex.identity?.version === "0.177.4" &&
      this.observer.accept(notification)
    )
      return;
    if (session && !this.execution.busy(session.id)) {
      this.planner
        .analysis(session)
        ?.observe(notification, session.activeTurnId);
      if (notification.method === "turn/completed" && notificationTurnId)
        this.approvals.settleTurn(session.id, notificationTurnId);
      this.turns.handleNotification(session, notification);
    }
  }

  handleRequestConflict(id: string | number): void {
    this.startingApprovals.invalidateCallback(id);
    this.approvals.invalidateCallback(id);
    this.userInputs.invalidateCallback(id);
  }

  handleServerRequest(request: CodexServerRequest): void {
    const threadId = extractString(request.params, ["threadId"]);
    const session = [...this.sessions.values()].find(
      (candidate) =>
        !candidate.detachedBinding &&
        (candidate.nativeId ?? candidate.threadId) === threadId,
    );
    if (session?.turnAgent?.runtime) {
      this.codex.rejectServerRequest(request.id);
      return;
    }
    if (request.method === "item/tool/requestUserInput") {
      this.userInputs.handleRequest(session, request);
      return;
    }
    const proposal = session && this.planner.analysis(session);
    if (proposal && session) {
      const reply =
        !this.draining &&
        session.status === "running" &&
        !this.execution.busy(session.id)
          ? proposal.reply(request, session.activeTurnId)
          : undefined;
      if (!reply) {
        proposal.invalidate();
        this.codex.rejectServerRequest(request.id);
      } else {
        try {
          this.codex.respondToServerRequest(request.id, reply);
        } catch {
          proposal.invalidate();
        }
      }
      return;
    }
    if (session?.compaction) {
      if (
        request.params.turnId === session.activeTurnId ||
        !session.activeTurnId
      )
        session.compaction.invalid = true;
      this.codex.rejectServerRequest(request.id);
      return;
    }
    if (
      session &&
      (this.planner.active(session.id) || this.execution.busy(session.id))
    ) {
      this.codex.rejectServerRequest(request.id);
      return;
    }
    if (
      session?.status === "starting" &&
      !session.activeTurnId &&
      (request.method === "mcpServer/elicitation/request" ||
        request.method === "item/fileChange/requestApproval" ||
        request.method === "item/commandExecution/requestApproval")
    ) {
      this.startingApprovals.defer(session.id, request);
      return;
    }
    this.approvals.handleRequest(session, request);
  }

  handleDiagnostic(diagnostic: Record<string, unknown>): void {
    for (const session of this.sessions.values())
      this.emit("runner.error", session, {
        code: "codex_protocol_error",
        diagnostic,
      });
  }

  handleExit(exit: Record<string, unknown>, stderrPresent: boolean): void {
    void this.execution.stop();
    for (const session of this.sessions.values()) {
      if (session.turnAgent?.main?.startsWith("remote:")) continue;
      this.turns.release(session);
      if (session.activeTurnId)
        this.approvals.settleTurn(session.id, session.activeTurnId);
    }
    this.userInputs.clearAll();
    if (this.draining) return;
    const exitDetails = {
      exitCode: typeof exit.code === "number" ? exit.code : null,
      signal: typeof exit.signal === "string" ? exit.signal : null,
    };
    for (const session of this.sessions.values()) {
      if (
        session.status === "closed" ||
        session.turnAgent?.main?.startsWith("remote:") ||
        (!session.activeTurnId && session.historySource === "corax")
      )
        continue;
      const failedTurnId = session.activeTurnId;
      session.status = "failed";
      session.activeTurnId = undefined;
      if (failedTurnId)
        this.publishTurn(
          "turn.failed",
          session,
          { code: "codex_process_exited", ...exitDetails },
          { turnId: failedTurnId },
        );
      else
        this.observer.publish("session.status", session, { status: "failed" });
      this.emit("runner.exited", session, {
        code: "codex_process_exited",
        ...exitDetails,
        stderr: stderrPresent ? "present_redacted" : "empty",
      });
    }
  }

  private async create(): Promise<Record<string, unknown>> {
    try {
      const before = codexProfile(this.codex);
      const persistent = before.capabilities.includes("history");
      const thread = await this.codex.startThread(
        this.workspace,
        false,
        "user",
      );
      const unavailable = commandUnavailable(this.state(), "session.create");
      if (unavailable) return unavailable;
      const after = codexProfile(this.codex);
      if (
        after.instanceId !== before.instanceId ||
        after.capabilities.includes("history") !== persistent
      )
        return resultError(
          "session_create_uncertain",
          "Native binding changed during thread creation",
        );
      const sessionId = randomUUID();
      const session: Session = {
        id: sessionId,
        threadId: thread.id,
        nativeId: thread.id,
        providerInstance: before.instanceId,
        persistent,
        workspace: this.workspace,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        contextSnapshot: createContextSnapshot({
          workspace: this.workspace,
          sessionId,
          threadId: thread.id,
        }),
        status: "idle",
      };
      this.persistSession(session, before.instanceId);
      this.emit("session.started", session, {
        workspace: session.workspace,
        contextSnapshot: session.contextSnapshot,
      });
      this.sessions.set(session.id, session);
      return {
        ok: true,
        sessionId: session.id,
        threadId: session.threadId,
        nativePersistence: persistent ? "persistent" : "temporary",
      };
    } catch (error) {
      const unavailable = commandUnavailable(this.state(), "session.create");
      if (unavailable) return unavailable;
      const code =
        error instanceof CodexRpcError
          ? error.code === "codex_auth_required"
            ? error.code
            : "session_rejected"
          : "session_create_uncertain";
      const message = redactSensitiveText(
        error instanceof Error ? error.message : "Codex thread creation failed",
        2_000,
      );
      return resultError(code, message);
    }
  }

  private persistSession(session: Session, instanceId: string): void {
    if (!this.store) return;
    const now = new Date().toISOString();
    session.updatedAt = now;
    this.store.saveSession({
      id: session.id,
      threadId: session.threadId,
      workspace: session.workspace,
      status: session.status,
      createdAt: session.createdAt ?? now,
      updatedAt: now,
      contextSnapshot: session.contextSnapshot,
      binding: {
        version: 1,
        conversationId: session.id,
        generation: 1,
        instanceId,
        nativeId: session.nativeId ?? session.threadId,
        state: "active",
        persistence: session.persistent ? "persistent" : "temporary",
      },
      activeTurnId: session.activeTurnId,
      lastTerminalTurnId: session.lastTerminalTurnId,
    });
  }

  private async serialize<T>(
    sessionId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    const previous = this.queues.get(sessionId) ?? Promise.resolve();
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.catch(() => undefined).then(() => gate);
    this.queues.set(sessionId, tail);
    await previous.catch(() => undefined);
    try {
      return await operation();
    } finally {
      release();
      if (this.queues.get(sessionId) === tail) this.queues.delete(sessionId);
    }
  }
}
