import { managedFor } from "@corax/protocol";
import { isIsolatedChat, projectChatOnly } from "@corax/protocol";
import { sessionTarget } from "./handoff.js";
import {
  isCodexRelayInstance,
  remoteAgent,
  relayProfile,
  supportedChatPermissions,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
import { referenceLabels, isMaterials } from "@corax/protocol";
import {
  sameBinding,
  detachedChatGuard,
  dispatchGuard,
  nativeSelection,
} from "./resume-binding.js";
import { prepareLocalCarrier } from "./local-conversation.js";
import { AnalysisProposal } from "../codex/analysis-proposal.js";
import { compactRequest, compactSelection } from "./native-compact.js";
import { createHash, randomUUID } from "node:crypto";
import {
  defaultPolicy,
  canChooseChatPermission,
  supportsClaudeGateway,
  isChatPermission,
  allowsHandoffTool,
  nativePlanTask,
  routePrompt,
  selectableModel,
  supports,
  type CoraxCommand,
  type ModelOption,
} from "@corax/protocol";
import type { CodexAppServerPort } from "../codex/app-server.js";
import { codexProfile } from "../codex/profile.js";
import { isNativeModel } from "../codex/models.js";
import type { Session } from "./session-state.js";
import type { Providers } from "../providers/service.js";
import type { Memories } from "../memory/service.js";
import type { Extensions } from "../extensions/service.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { Planner } from "../orchestration/planner.js";
import type { TurnService } from "./turn-service.js";
import {
  commandUnavailable,
  type RunnerStateReader,
} from "./runner-availability.js";
import { delegationIntent, executionChoice } from "../orchestration/policy.js";
import { reporterAvailable } from "../orchestration/independent-reporter.js";
import { checkHandoff, handoffContext } from "./handoff.js";
import { remoteTurn } from "./remote-turn.js";
import { loadTurnContext } from "../context/workspace-context.js";
type Dependencies = {
  store?: PersistenceStore;
  assets?: import("./runner-assets.js").RunnerAssetRegistry;
  approvals: import("./approval-service.js").ApprovalService;
  turns: TurnService;
  planner: Planner;
  providers: Providers;
  codex: CodexAppServerPort;
  memories: Memories;
  unassociated?: boolean;
  extensions: Extensions;
  state: RunnerStateReader;
  models: () => ModelOption[];
  reloadCatalog: boolean;
  listModels: () => Promise<unknown>;
  defaultModel: () => string | undefined;
  knownExecutor: (id?: string) => boolean;
  memoryModel: (id?: string) => string;
};
function resultError(code: string, message: string) {
  return { ok: false, error: { code, message } };
}
export async function startRequest(
  deps: Dependencies,
  session: Session,
  command: Extract<CoraxCommand, { type: "turn.send" }>,
  reserve?: () => void,
) {
  if (session.historySource === "corax" && session.localUncertain)
    return resultError(
      "turn_state_unknown",
      "Local execution carrier is unconfirmed",
    );
  const guard = session.detachedBinding ? detachedChatGuard : dispatchGuard;
  let current = guard(deps.codex, session, deps.store?.bindings);
  if (!current())
    return resultError("binding_changed", "Native binding changed");
  const requested = command.permission;
  const profile = codexProfile(deps.codex);
  const claude = requested?.instanceId.startsWith("claude:")
    ? requested
    : undefined;
  const gemini = requested?.instanceId.startsWith("gemini:")
    ? requested
    : undefined;
  const relay = isCodexRelayInstance(requested?.instanceId)
    ? requested
    : undefined;
  const grok = requested?.instanceId.startsWith("grok-build:")
    ? requested
    : undefined;
  const isolated = requested?.instanceId.startsWith("antigravity:")
    ? requested
    : undefined;
  const projectAgent = isolated ?? grok;
  const nativeRemote = claude ?? gemini ?? projectAgent ?? relay;
  const runtime = isolated
    ? "antigravity"
    : grok
      ? "grok-build"
      : relay
        ? "codex-relay"
        : claude
          ? "claude"
          : "gemini";
  if (
    nativeRemote &&
    (!isChatPermission(nativeRemote) ||
      !command.main?.startsWith("remote:") ||
      !command.messageId ||
      command.historySource !== "corax" ||
      session.historySource !== "corax" ||
      command.retryOf ||
      command.handoffTool ||
      command.executor ||
      command.secondExecutor ||
      !["native", "plan"].includes(routePrompt(command.text)) ||
      /^\s*\/skill(?:\s|$)/.test(command.text) ||
      deps.unassociated ||
      (relay &&
        (routePrompt(command.text) !== "native" ||
          remoteAgent(command.main) !== "codex")))
  )
    return resultError("capability_unavailable", "Native Agent unavailable");
  if (
    requested &&
    !nativeRemote &&
    (!isChatPermission(requested) ||
      !canChooseChatPermission(profile) ||
      requested.instanceId !== profile.instanceId ||
      command.main !== "codex" ||
      session.historySource !== "corax" ||
      command.historySource !== "corax" ||
      !command.messageId ||
      routePrompt(command.text) !== "native" ||
      /^\s*\/skill(?:\s|$)/.test(command.text))
  )
    return resultError("capability_unavailable", "Chat permission unavailable");
  if (routePrompt(command.text) === "compact") {
    if (session.status === "start_unknown")
      return resultError("turn_state_unknown", "Unconfirmed turn");
    if (session.activeTurnId || session.status === "starting")
      return resultError("turn_active", "Turn in progress");
    const model = compactSelection(deps.codex, session, deps.store?.bindings);
    if (!model || !command.messageId || !compactRequest(command))
      return resultError(
        "capability_unavailable",
        "Native compaction unavailable",
      );
    reserve?.();
    deps.planner.release(session.id);
    session.retrySource = undefined;
    session.reportMode = undefined;
    session.nativeApprovalEligible = false;
    session.turnAgent = {
      main: "codex",
      nativeMode: "compact",
      model: model.id,
    };
    return deps.turns.start(session, command.messageId, undefined);
  }
  const policy = deps.store ? deps.providers.policy() : defaultPolicy;
  if (
    command.handoffTool &&
    (!command.handoff ||
      !command.main ||
      command.main === "codex" ||
      !allowsHandoffTool(command.text, policy))
  )
    return resultError("capability_unavailable", "Handoff tool unavailable");
  const task = nativePlanTask(command.text);
  const nativePlan = task !== undefined;
  if (
    nativePlan &&
    (!task ||
      (!nativeRemote &&
        ((command.main && command.main !== "codex") ||
          command.executor ||
          !supports(codexProfile(deps.codex), "plan") ||
          (session.historySource !== "corax" &&
            !isNativeModel(
              deps.codex.threadModel?.(session.nativeId ?? session.threadId),
            )))))
  )
    return resultError("capability_unavailable", "Native Plan unavailable");
  if (
    command.materials &&
    (!isMaterials(command.materials) ||
      command.materials.some(
        (item) =>
          (item.kind !== "image" &&
            redactSensitiveText(item.text) !== item.text) ||
          redactSensitiveText(item.label) !== item.label,
      ) ||
      command.text.trimStart().startsWith("/") ||
      delegationIntent(command.text, policy) !== "native" ||
      command.retryOf ||
      command.handoffTool ||
      session.historySource !== "corax" ||
      command.historySource !== "corax")
  )
    return resultError(
      "capability_unavailable",
      "Materials unavailable for this request",
    );
  const images = command.materials
    ?.filter((m) => m.kind === "image")
    .map((m) => m.text);
  const materials = command.materials
    ? { text: referenceLabels(command.materials) }
    : undefined;
  const intent = nativePlan ? "native" : delegationIntent(command.text, policy);
  const choice = executionChoice(command.text, command.executor);
  if (choice === "invalid")
    return resultError("model_not_available", "Unknown or conflicting target");
  const planning = intent !== "native";
  if (planning && deps.unassociated)
    return resultError("capability_unavailable", "Project required");
  if (requested && planning)
    return resultError("capability_unavailable", "Not an ordinary native turn");
  if (
    session.detachedBinding &&
    (planning ||
      (nativePlan && !nativeRemote) ||
      !command.main ||
      command.main === "codex")
  )
    return resultError("binding_changed", "Not a detached text request");
  const nativeTarget = !command.main || command.main === "codex";
  // A local history replay need not have loaded this process's catalogue.
  const selectedLocally =
    session.historySource === "corax" && command.selection;
  if (
    !deps.models().length &&
    (planning || (nativeTarget && (selectedLocally || deps.reloadCatalog)))
  ) {
    await deps.listModels();
    const blocked = commandUnavailable(deps.state(), command.type);
    if (blocked) return blocked;
    if (!current())
      return resultError("binding_changed", "Native binding changed");
  }
  const executor = planning
    ? (command.executor ?? command.selection?.id)
    : undefined;
  const remote =
    command.main && command.main !== "codex"
      ? deps.providers.resolve(command.main)
      : undefined;
  if (command.main && command.main !== "codex" && !remote)
    return resultError("model_not_available", "Agent unavailable");
  if (projectChatOnly(command.main) || projectAgent) {
    if (
      !projectAgent ||
      remoteAgent(command.main) !== runtime ||
      remote?.provider.transport !== (isolated ? "gemini" : "xai") ||
      command.selection?.effort ||
      command.selection?.serviceTier ||
      session.detachedBinding ||
      command.materials ||
      planning ||
      nativePlan ||
      command.text.trimStart().startsWith("/")
    )
      return resultError(
        "capability_unavailable",
        "Unsupported project conversation operation",
      );
  }
  if (nativeRemote) {
    const live = relayProfile(remote?.provider.routing, command.main);
    if (
      !live ||
      (isolated
        ? !isIsolatedChat(live) || isolated.mode !== "approval-required"
        : !supportedChatPermissions(live).includes(nativeRemote.mode)) ||
      (nativePlan && !supports(live, "plan"))
    )
      return resultError(
        "capability_unavailable",
        "Agent permission unavailable",
      );
    if (live.instanceId !== nativeRemote.instanceId)
      return resultError("binding_changed", "Agent instance changed");
  }
  if (
    remote &&
    ((claude && remoteAgent(remote.ref) !== "claude-code") ||
      (gemini && remoteAgent(remote.ref) !== "gemini") ||
      (command.handoffTool && !!remoteAgent(remote.ref)) ||
      (claude && !supportsClaudeGateway(remote.provider.transport)) ||
      (gemini && remote.provider.transport !== "gemini") ||
      (command.handoffTool && remote.provider.transport === "anthropic"))
  )
    return resultError(
      "capability_unavailable",
      "Unsupported provider capability",
    );
  const retry = command.retryOf ? session.retrySource : undefined;
  if (
    command.retryOf &&
    (!retry ||
      !remote ||
      retry.main !== remote.ref ||
      session.status !== "failed" ||
      session.lastTerminalTurnId !== command.retryOf ||
      planning ||
      nativePlan ||
      command.handoff ||
      command.handoffTool ||
      command.executor ||
      command.secondExecutor ||
      command.selection ||
      !command.messageId ||
      command.historySource !== "corax")
  )
    return resultError("binding_changed", "Retry source unavailable");
  const selection = retry?.selection ?? command.selection;
  if (selection && nativeTarget && !selectableModel(deps.models(), selection))
    return resultError(
      "model_not_available",
      "Unsupported native model selection",
    );
  if (
    selection &&
    !nativeTarget &&
    (!remote ||
      selection.id !== remote.ref ||
      selection.serviceTier !== undefined ||
      (selection.effort !== undefined &&
        !remote.provider.reasoningEfforts?.[remote.model]?.efforts.includes(
          selection.effort,
        )))
  )
    return resultError(
      "model_not_available",
      "Unsupported model reasoning effort",
    );
  if (
    planning &&
    policy.reporter &&
    (remote ||
      (session.historySource === "corax"
        ? codexProfile(deps.codex).instanceId
        : session.providerInstance) !== policy.reporter.instanceId ||
      !reporterAvailable(deps.codex, policy.reporter, deps.models()))
  )
    return resultError("reporter_unavailable", "Reporter unavailable");
  if (remote && /^\s*\/skill(?:\s|$)/.test(command.text))
    return resultError(
      "skill_unavailable",
      "Local skills require a native agent",
    );
  if (planning && !remote && deps.codex.identity?.version !== "0.177.4")
    return resultError(
      "capability_unavailable",
      "Cannot verify read-only isolation",
    );
  if (
    planning &&
    choice === "policy" &&
    policy.participation === "selfFirst" &&
    !remote &&
    !deps.codex.generateInThread
  )
    return resultError("capability_unavailable", "Cannot isolate main agent");
  if (
    !deps.knownExecutor(executor) ||
    (command.secondExecutor &&
      (!planning || !deps.knownExecutor(command.secondExecutor)))
  )
    return resultError("model_not_available", "Unknown executor");
  if (planning && !current())
    return resultError("binding_changed", "Native binding changed");
  if (
    planning &&
    !deps.planner
      .scope(session.id, executor, session)
      .profiles.some((p) => p.harness !== "checksum")
  )
    return resultError(
      "model_not_available",
      "No independent executor available",
    );
  if (
    session.activeTurnId ||
    ["starting", "running", "interrupt_requested", "start_unknown"].includes(
      session.status,
    )
  )
    return resultError(
      session.status === "start_unknown" ? "turn_state_unknown" : "turn_active",
      "Turn in progress",
    );
  const main = remote?.ref ?? "codex";
  const managed = deps.providers.managed();
  const selectedProfile = managedFor(
    managed,
    remote?.ref ?? selection?.id ?? deps.defaultModel(),
  );
  if (
    selectedProfile?.requireApproval &&
    requested &&
    requested.mode !== "approval-required"
  )
    return resultError("capability_unavailable", "Profile requires approval");
  // A failed request now appears in History. Rebuilding a handoff from that
  // history would feed the model its own partial response. Only retry a pure
  // API request with the same verified prompt, never a transfer or tool call.
  if (
    images?.length &&
    (remote ||
      deps.codex.identity?.version !== "0.177.4" ||
      !deps
        .models()
        .some(
          (m) => m.id === (selection?.id ?? deps.defaultModel()) && m.images,
        ))
  )
    return resultError("image_unavailable", "Model does not accept images");
  const target =
    nativeRemote &&
    !nativePlan &&
    !planning &&
    !materials &&
    !session.detachedBinding
      ? sessionTarget(session, main, nativeRemote, deps.providers)
      : undefined;
  const { transfer, failure } = retry
    ? { transfer: undefined, failure: undefined }
    : checkHandoff(deps.store, session, command, target?.continuation);
  if (failure) return resultError(failure, "Handoff not confirmed");
  if (!remote && session.historySource === "corax") {
    const failure = await prepareLocalCarrier(session, deps.codex, deps.store);
    if (failure) return resultError(failure, "Local continuation unavailable");
    current = guard(deps.codex, session, deps.store?.bindings);
    if (!current())
      return resultError("binding_changed", "Native binding changed");
    if (
      nativePlan &&
      !isNativeModel(
        deps.codex.threadModel?.(session.nativeId ?? session.threadId),
      )
    )
      return resultError("capability_unavailable", "Native Plan unavailable");
  }
  let skill;
  try {
    if (!remote)
      skill = await deps.extensions.context(
        session.id,
        command.text,
        selectedProfile?.reviewSource,
      );
  } catch {
    return resultError("skill_unavailable", "Skill unavailable");
  }
  // A model-specific preference must not be sent to a different API connection.
  const isolateExecution =
    planning &&
    (!!command.secondExecutor ||
      ((remote || executor?.startsWith("remote:")) &&
        remote?.ref !== executor));
  if (session.rebuildSummary !== undefined && (remote || transfer))
    return resultError(
      "rebuild_native_first",
      "Complete the confirmed native handoff first",
    );
  const context =
    remote || transfer
      ? handoffContext(
          task ?? command.text,
          transfer,
          skill,
          planning,
          materials,
        )
      : await loadTurnContext(
          session,
          task ?? command.text,
          deps.store,
          () =>
            deps.memories.context(
              session.id,
              isolateExecution
                ? ""
                : deps.memoryModel(planning ? executor : selection?.id),
            ),
          skill,
          planning,
          materials,
          deps.unassociated,
        );
  if (materials && context.nativeInput?.references.materials !== materials.text)
    return resultError(
      "capability_unavailable",
      "Materials cannot be sent intact",
    );
  const stopped = commandUnavailable(deps.state(), command.type);
  if (stopped) return stopped;
  if (!current())
    return resultError("binding_changed", "Native binding changed");
  if (deps.providers.managed()?.revision !== managed?.revision)
    return resultError("binding_changed", "Agent settings changed");
  const eligibleRetry =
    !materials &&
    !nativeRemote &&
    remote &&
    !planning &&
    !transfer &&
    !command.handoff &&
    !command.handoffTool &&
    !command.executor &&
    !command.secondExecutor &&
    command.messageId &&
    session.historySource === "corax" &&
    command.historySource === "corax" &&
    deps.store?.bindings &&
    context.request === command.text;
  const retrySource =
    eligibleRetry && command.messageId && remote
      ? {
          messageId: command.messageId,
          main: remote.ref,
          selection,
          binding: deps.store?.bindings?.latest(session.id),
          requestDigest: createHash("sha256")
            .update(
              JSON.stringify([
                session.workspace,
                session.threadId,
                session.id,
                remote.ref,
                remote.provider.baseUrl,
                context.request,
                context.prompt,
                selection?.effort,
              ]),
            )
            .digest("hex"),
        }
      : undefined;
  if (
    retry &&
    (!retrySource ||
      retrySource.requestDigest !== retry.requestDigest ||
      (retry.binding
        ? !sameBinding(retrySource.binding, retry.binding)
        : !!retrySource.binding))
  )
    return resultError("binding_changed", "Retry no longer matches");
  if (
    requested &&
    !nativeRemote &&
    (skill ||
      requested.instanceId !== deps.codex.providerInstanceId ||
      !canChooseChatPermission(codexProfile(deps.codex)) ||
      session.localCarrier?.instanceId !== requested.instanceId)
  )
    return resultError(
      "capability_unavailable",
      "Chat permission binding changed",
    );
  const chatPermission = nativeRemote
    ? nativePlan || isolated
      ? "read-only"
      : nativeRemote.mode
    : !remote && canChooseChatPermission(profile)
      ? planning || nativePlan || skill
        ? "read-only"
        : (requested?.mode ??
          (session.historySource === "corax" ? "read-only" : "on-request"))
      : undefined;
  session.reportMode = policy.report;
  session.turnAgent = {
    main,
    ...(remote && remoteAgent(main)
      ? { stationName: remote.provider.name }
      : {}),
    ...(chatPermission ? { chatPermission } : {}),
    ...(nativeRemote ? { runtime } : nativePlan ? { nativeMode: "plan" } : {}),
    model: remote?.model ?? selection?.id ?? deps.defaultModel(),
    ...(!remote && (selection || deps.defaultModel())
      ? {
          nativeSelection: selection ??
            nativeSelection(deps.codex, session, deps.store?.bindings) ?? {
              id: deps.defaultModel()!,
            },
        }
      : {}),
    handoff: transfer?.live ? undefined : transfer?.digest,
    ...(command.handoffTool ? { handoffTool: command.handoffTool } : {}),
    throughSeq: transfer?.live ? undefined : transfer?.throughSeq,
  };
  deps.planner.release(session.id);
  const thread = session.nativeId ?? session.threadId;
  const instance = session.providerInstance;
  const model = session.turnAgent.model;
  const eligible = () =>
    deps.codex.hasAnalysisTool?.(thread) === true &&
    deps.state() === "ready" &&
    !session.persistent &&
    deps.codex.identity?.version === "0.177.4" &&
    !!instance &&
    instance !== "codex:unknown" &&
    instance === session.providerInstance &&
    instance === deps.codex.providerInstanceId &&
    (session.nativeId ?? session.threadId) === thread &&
    isNativeModel(model) &&
    model === deps.codex.threadModel?.(thread) &&
    session.turnAgent?.main === "codex" &&
    session.turnAgent.model === model &&
    !session.turnAgent.nativeMode &&
    !session.turnAgent.handoff &&
    !deps.codex.history &&
    current();
  const tool =
    planning &&
    choice === "independent" &&
    !remote &&
    !executor &&
    policy.mode === "manual" &&
    policy.participation === "coordinate" &&
    eligible()
      ? new AnalysisProposal(
          thread,
          (turn) => session.activeTurnId === turn && eligible(),
        )
      : undefined;
  const prepared = nativePlan
    ? {
        ...context,
        request:
          command.text.slice(0, command.text.length - task.length) +
          context.request,
      }
    : deps.planner.prepare(
        session,
        context,
        remote
          ? `${remote.provider.name} · ${remote.model}`
          : session.turnAgent.model,
        executor,
        remote?.ref,
        planning ? policy : undefined,
        choice === "independent",
        tool,
        command.secondExecutor,
      );
  reserve?.();
  if (command.materials && command.messageId)
    deps.store?.desk?.set(
      session.id,
      "ref:" + command.messageId,
      { items: command.materials },
      0,
    );
  if (images?.length) prepared.images = images;
  session.retrySource = retrySource;
  session.ordinaryNativeTurn = !planning && !nativePlan && !remote;
  session.nativeApprovalEligible =
    (session.ordinaryNativeTurn || !!nativeRemote) &&
    !skill &&
    chatPermission !== "read-only";
  const result = await deps.turns.start(
    session,
    command.messageId ?? randomUUID(),
    prepared,
    selection,
    remote && nativeRemote
      ? async (prompt, signal, onRead, publish) => {
          const id = session.activeTurnId;
          if (!id) throw Error("binding_changed");
          try {
            const currentTurn = () =>
              deps.state() === "ready" &&
              session.activeTurnId === id &&
              deps.providers.routeCurrent(remote.ref, managed) &&
              current();
            const live = target && {
              ...target,
              turnId: id,
              generation: transfer?.live
                ? target.continuation?.generation
                : undefined,
            };
            if (relay)
              return await remoteTurn(
                deps.providers,
                remote.ref,
                context.request,
                {
                  current: currentTurn,
                  sessionId: session.id,
                  bindings: deps.store?.bindings,
                  tool: false,
                  planning: false,
                  selection,
                  chat: {
                    permission: relay,
                    live,
                    activity: (input) =>
                      deps.turns.acceptRuntimeActivity(session, input),
                    ask: (request, thread, turn, reply) =>
                      deps.approvals.requestCodexRelay(
                        session,
                        request,
                        thread,
                        turn,
                        reply,
                      ),
                  },
                },
              )(prompt, signal, onRead, publish);
            const ask = (
              tool: string,
              summary: string,
              reply: (
                decision: import("@corax/protocol").ApprovalDecision,
              ) => void,
            ) =>
              deps.approvals.requestNativeTool(
                session,
                grok ? "grok-build" : claude ? "claude" : "gemini",
                tool,
                summary,
                reply,
              );
            if (projectAgent) {
              if (!live) throw Error("capability_unavailable");
              return await deps.providers.projectChat(
                remote.ref,
                prompt,
                signal,
                {
                  assets: deps.assets,
                  workspace: session.workspace,
                  live,
                  instanceId: projectAgent.instanceId,
                  ask,
                  onDelta: publish,
                },
                currentTurn,
              );
            }
            if (claude)
              return await deps.providers.claude(
                remote.ref,
                prompt,
                signal,
                {
                  assets: deps.assets,
                  instanceId: claude.instanceId,
                  live,
                  workspace: session.workspace,
                  mode: claude.mode,
                  onDelta: publish,
                  plan: nativePlan,
                  ask,
                  supervised: () => deps.turns.supervised(session, id),
                },
                currentTurn,
              );
            return await deps.providers.gemini(
              remote.ref,
              prompt,
              signal,
              {
                assets: deps.assets,
                instanceId: gemini!.instanceId,
                live,
                workspace: session.workspace,
                mode: gemini!.mode,
                onDelta: publish,
                plan: nativePlan,
                ask,
                check: currentTurn,
                activity: (input) =>
                  deps.turns.acceptRuntimeActivity(session, input),
              },
              currentTurn,
            );
          } finally {
            deps.approvals.settleTurn(session.id, id);
          }
        }
      : remote
        ? remoteTurn(deps.providers, remote.ref, context.request, {
            current: () => deps.state() === "ready" && current(),
            sessionId: session.id,
            bindings: deps.store?.bindings,
            transfer,
            tool: !!command.handoffTool,
            planning,
            selection: selection?.id === remote.ref ? selection : undefined,
          })
        : undefined,
    command.retryOf,
  );
  if (
    !result.ok &&
    !session.activeTurnId &&
    String(session.status) !== "start_unknown"
  )
    deps.planner.release(session.id);
  return result;
}
