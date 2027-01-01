import { managedFor } from "@corax/protocol";
import { assist, bindManagedAgents, type AssistRequest } from "./managed.js";
import { projectChatOnly } from "@corax/protocol";
import {
  openProjectSession,
  type ProjectInput,
  type ProjectTurn,
} from "../acp/project-session.js";
import { inspectAcp } from "../acp/discovery.js";
import { openGoogleSession, type GoogleInput } from "../gemini/session.js";
import { openClaudeSdk, type SdkInput } from "../claude/sdk-session.js";
import { LiveSessions } from "./live-sessions.js";
import { openCodexRelay, type RelayInput } from "../codex/relay.js";
import { StreamRedaction } from "../security/stream-redaction.js";
import { CliInventory } from "./cli-inventory.js";
import { claudeRuntime } from "../claude/runtime.js";
import { geminiRuntime } from "../gemini/runtime.js";
import { messagesGateway } from "../claude/gateway.js";
import { stationSources } from "./station-sources.js";
import { ModelChecks } from "./model-check.js";
import {
  hasTarget,
  relayProfile,
  remoteModel,
  remoteAgent,
  type ModelRouting,
} from "@corax/protocol";
import {
  runCodexRelay,
  type CliScope,
  type RelayChat,
} from "../codex/relay.js";
import { runClaude, type ClaudeTurn } from "../claude/runtime.js";
import { runGemini, type GeminiTurn } from "../gemini/runtime.js";
import { randomUUID } from "node:crypto";
import {
  classifyModelAgent,
  supportsClaudeGateway,
  isRemoteRef,
  providerUrl,
  remoteRef,
  isProviderInfo,
  isLocalProviderInfo,
  type ProviderCommand,
  type ProviderSettings,
  type LocalProviderInfo,
  type ReasoningLevel,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
import { Retryable } from "../harness/worker.js";
import { ProviderStore } from "./store.js";
import {
  catalog,
  completion,
  completionResult,
  type PublishText,
  ProviderFailure,
} from "./compatible.js";
import { messages, messagesHeaders } from "./anthropic.js";
import { readHandoff, type ToolHandoff } from "./handoff-tool.js";
import { nativeVault, type Vault } from "./credentials.js";
import { Channels } from "../channels/service.js";
import { existsSync } from "node:fs";
export class Providers {
  private readonly codexSessions = new LiveSessions<
    RelayInput,
    Awaited<ReturnType<typeof runCodexRelay>>
  >();
  private readonly antigravitySessions = new LiveSessions<
    ProjectInput,
    import("./compatible.js").CompletionResult
  >();
  private readonly grokSessions = new LiveSessions<
    ProjectInput,
    import("./compatible.js").CompletionResult
  >();
  private readonly googleSessions = new LiveSessions<
    GoogleInput,
    Awaited<ReturnType<typeof runGemini>>
  >();
  private readonly sdkSessions = new LiveSessions<
    SdkInput,
    Awaited<ReturnType<typeof runClaude>>
  >();
  private readonly pools = [
    this.codexSessions,
    this.sdkSessions,
    this.antigravitySessions,
    this.grokSessions,
    this.googleSessions,
  ];
  private readonly kinds = [
    "codex",
    "claude-code",
    "antigravity",
    "grok-build",
    "gemini",
  ] as const;
  resources(id: string) {
    return this.pools.flatMap(
      (pool, index) => pool.resource(id, this.kinds[index]) ?? [],
    );
  }
  async releaseIdle(id: string, generation: string) {
    const pool = this.pools.find(
      (pool, index) =>
        pool.resource(id, this.kinds[index])?.generation === generation,
    );
    if (!pool) throw new ProviderFailure("binding_changed");
    await pool.releaseIdle(id, generation);
  }
  sessionStatus(id: string) {
    const statuses = this.pools.map((pool) => pool.status(id));
    return {
      nativeSessions: statuses.filter((status) => status.held).length,
      blocked: statuses.some((status) => status.blocked),
    };
  }
  continuation(id: string, identity: string, previous: string) {
    for (const pool of this.pools) {
      const generation = pool.lookup(id, identity, previous);
      if (generation) return generation;
    }
  }
  async releaseSession(id: string) {
    await Promise.all(this.pools.map((pool) => pool.release(id)));
  }
  async drainSessions() {
    await this.auxiliary?.catch(() => {});
    await Promise.all(this.pools.map((pool) => pool.drain()));
  }
  private readonly inventory: CliInventory;
  private readonly checks = new ModelChecks();
  private scope?: CliScope;
  private discoveryAssets?: Parameters<typeof inspectAcp>[1];
  attachDiscovery(assets: Parameters<typeof inspectAcp>[1]) {
    this.discoveryAssets = assets;
  }
  attachWorkspace(scope: CliScope) {
    this.scope = scope;
  }
  private bots?: Channels;
  private channels() {
    return (this.bots ??= new Channels(this.store().channels(), {
      available: (ref) => !!this.resolve(ref),
      answer: (ref, text, signal) => this.generate(ref, text, signal),
    }));
  }
  restoreChannels() {
    if (!this.databasePath || !existsSync(this.databasePath + ".channels"))
      return;
    try {
      this.channels().restore();
    } catch {
      /* Surface storage failures through channel.manage/list. */
    }
  }
  async manageChannels(command: import("@corax/protocol").ChannelCommand) {
    try {
      if (this.control.signal.aborted)
        return {
          ok: false,
          error: { code: "channel_stale", message: "channel_stale" },
        };
      return await this.channels().command(command);
    } catch {
      return {
        ok: false,
        error: { code: "channel_storage", message: "channel_storage" },
      };
    }
  }
  private db?: ProviderStore;
  private pending = false;
  private discovery?: {
    id: string;
    candidates: LocalProviderInfo[];
    stations: ReturnType<typeof stationSources>;
    expiresAt: number;
  };
  private readonly control = new AbortController();
  constructor(
    private readonly history: string | undefined,
    private readonly vault: Vault = nativeVault,
    private readonly request = fetch,
    private readonly databasePath?: string,
    private readonly discoverLocal?: () => Promise<LocalProviderInfo[]>,
    inventory = new CliInventory(),
    private readonly localStations = stationSources,
  ) {
    this.inventory = inventory;
  }
  private store() {
    const source = this.history ?? this.databasePath;
    if (!source) throw new ProviderFailure("provider_storage");
    return (this.db ??= new ProviderStore(
      source,
      this.vault,
      this.databasePath,
    ));
  }
  managed() {
    return this.history || this.databasePath
      ? this.store().managed()
      : undefined;
  }
  routeCurrent(ref: string, previous: ReturnType<Providers["managed"]>) {
    const next = this.managed();
    return (
      next?.revision === previous?.revision ||
      ((next?.mcpOutput ?? "reject") === (previous?.mcpOutput ?? "reject") &&
        JSON.stringify(managedFor(next, ref)) ===
          JSON.stringify(managedFor(previous, ref)))
    );
  }
  bindAgents(
    bindings: import("../harness/worker.js").Binding[],
    main?: string,
  ) {
    return this.managed()
      ? bindManagedAgents(bindings, this.store().read(), main)
      : bindings;
  }
  private auxiliary?: Promise<Awaited<ReturnType<typeof assist>>>;
  async assist(request: AssistRequest) {
    if (this.auxiliary || this.control.signal.aborted) throw Error("desk_busy");
    const pending = assist(
      request,
      () => this.managed(),
      async (prompt, signal) =>
        (await this.respond(request.ref, prompt, signal)).text,
    );
    this.auxiliary = pending;
    try {
      return await pending;
    } finally {
      this.auxiliary = undefined;
    }
  }
  settings() {
    return this.inventory.view(
      this.store().read(),
      this.scope?.unassociated ? undefined : this.scope?.workspace,
    );
  }
  policy(next?: import("@corax/protocol").AgentPolicy) {
    return this.store().policy(next);
  }
  stop() {
    this.bots?.stop();
    this.control.abort();
  }
  close() {
    this.stop();
    void this.drainSessions().catch(() => {});
    this.discovery = undefined;
    this.db?.close();
    this.db = undefined;
  }
  resolve(ref: string) {
    if (!isRemoteRef(ref)) return;
    const provider = this.settings().providers.find(
      (p) => p.id === ref.slice(7, 43),
    );
    const model = remoteModel(ref);
    if (provider && hasTarget(provider, ref)) return { provider, model, ref };
  }
  async generate(ref: string, prompt: string, signal: AbortSignal) {
    const selected = this.resolve(ref);
    if (!selected) throw new ProviderFailure("model_not_available");
    const { provider, model } = selected;
    if (remoteAgent(ref)) return (await this.respond(ref, prompt, signal)).text;
    if (provider.transport === "anthropic")
      return (await this.respond(ref, prompt, signal)).text;
    return completion(
      provider.baseUrl,
      this.store().key(provider),
      model,
      prompt,
      AbortSignal.any([signal, this.control.signal]),
      this.request,
    );
  }
  private chatBinding(
    ref: string,
    signal: AbortSignal,
    publish?: PublishText,
    relayInstance?: string,
  ) {
    const selected = this.resolve(ref);
    if (!selected) throw new ProviderFailure("model_not_available");
    const { provider, model } = selected;
    const key = this.store().key(provider);
    const activeSignal = AbortSignal.any([signal, this.control.signal]);
    const managed = this.managed();
    const check = () => {
      activeSignal.throwIfAborted();
      const active = this.resolve(ref);
      if (
        !this.routeCurrent(ref, managed) ||
        active?.provider.baseUrl !== provider.baseUrl ||
        active.provider.transport !== provider.transport ||
        active.provider.routing?.revision !== provider.routing?.revision ||
        (relayInstance &&
          relayProfile(active.provider.routing, ref)?.instanceId !==
            relayInstance) ||
        this.store().key(active.provider) !== key
      )
        throw new ProviderFailure("binding_changed");
    };
    const onDelta: PublishText | undefined = publish
      ? (delta, sample) => {
          check();
          publish(delta, sample);
        }
      : undefined;
    return {
      base: provider.baseUrl,
      transport: provider.transport,
      model,
      key,
      activeSignal,
      mcpOutput: managed?.mcpOutput,
      check,
      onDelta,
      includeUsage:
        provider.meters?.[model]?.includeUsage ??
        provider.transport === undefined,
    };
  }
  private runtimeId(
    ref: string,
    turn: { instanceId: string; textOnly?: boolean; workspace: string },
  ) {
    if (turn.textOnly) return turn.instanceId;
    const agent = remoteAgent(ref);
    const profile = agent && this.inventory.profile(agent);
    if (
      !profile ||
      this.scope?.unassociated ||
      this.scope?.workspace !== turn.workspace ||
      relayProfile(this.resolve(ref)?.provider.routing, ref)?.instanceId !==
        turn.instanceId
    )
      throw new ProviderFailure("binding_changed");
    return profile.instanceId;
  }
  async claude(
    ref: string,
    prompt: string,
    signal: AbortSignal,
    turn: ClaudeTurn,
    current: () => boolean,
  ) {
    const bound = this.chatBinding(
      ref,
      signal,
      undefined,
      turn.textOnly ? undefined : turn.instanceId,
    );
    const instanceId = this.runtimeId(ref, turn);
    if (
      remoteAgent(ref) !== "claude-code" ||
      !supportsClaudeGateway(bound.transport)
    )
      throw new ProviderFailure("capability_unavailable");
    const check = () => {
      bound.check();
      if (!current()) throw new ProviderFailure("binding_changed");
    };
    const stream = turn.onDelta && new StreamRedaction(turn.onDelta, bound.key);
    const binding = { ...bound, check, request: this.request };
    const input: SdkInput = {
      binding,
      prompt,
      turn: {
        ...turn,
        instanceId,
        onDelta: stream ? (delta) => stream.push(delta) : undefined,
      },
    };
    const sdk =
      turn.live &&
      this.inventory.profile("claude-code")?.runtimeVersion === "2.1.352";
    const result =
      sdk && turn.live
        ? await this.sdkSessions.run(
            turn.live,
            () => openClaudeSdk(input.turn, bound.model),
            input,
          )
        : await runClaude(binding, input.turn, prompt);
    check();
    stream?.finishAll();
    return result;
  }
  async projectChat(
    ref: string,
    prompt: string,
    signal: AbortSignal,
    turn: ProjectTurn,
    current: () => boolean,
  ) {
    const bound = this.chatBinding(ref, signal, undefined, turn.instanceId);
    const agent = remoteAgent(ref);
    if (!(
      (agent === "grok-build" && bound.transport === "xai") ||
      (agent === "antigravity" && bound.transport === "gemini")
    ))
      throw new ProviderFailure("capability_unavailable");
    const instanceId = this.runtimeId(ref, turn);
    const check = () => {
      bound.check();
      if (!current()) throw new ProviderFailure("binding_changed");
    };
    const stream = turn.onDelta && new StreamRedaction(turn.onDelta, bound.key);
    const input: ProjectInput = {
      agent,
      binding: { ...bound, check, request: this.request },
      turn: {
        ...turn,
        instanceId,
        onDelta: stream ? (delta) => stream.push(delta) : undefined,
      },
      prompt,
    };
    check();
    const sessions =
      agent === "antigravity" ? this.antigravitySessions : this.grokSessions;
    const result = await sessions.run(
      turn.live,
      () => openProjectSession(input),
      input,
    );
    check();
    stream?.finishAll();
    return result;
  }
  async gemini(
    ref: string,
    prompt: string,
    signal: AbortSignal,
    turn: Omit<GeminiTurn, "model" | "key" | "signal">,
    current: () => boolean,
  ) {
    const bound = this.chatBinding(
      ref,
      signal,
      undefined,
      turn.textOnly ? undefined : turn.instanceId,
    );
    const instanceId = this.runtimeId(ref, turn);
    if (bound.transport !== "gemini")
      throw new ProviderFailure("capability_unavailable");
    const check = () => {
      bound.check();
      if (!current()) throw new ProviderFailure("binding_changed");
    };
    const stream = turn.onDelta && new StreamRedaction(turn.onDelta, bound.key);
    check();
    if (remoteAgent(ref) !== "gemini")
      throw new ProviderFailure("binding_changed");
    if (
      turn.live &&
      this.inventory.profile("gemini")?.runtimeVersion === "0.73.0"
    ) {
      const input: GoogleInput = {
        binding: { ...bound, check, request: this.request },
        turn: {
          ...turn,
          instanceId,
          onDelta: stream ? (delta) => stream.push(delta) : undefined,
        },
        prompt,
      };
      const result = await this.googleSessions.run(
        turn.live,
        () => openGoogleSession(input),
        input,
      );
      check();
      stream?.finishAll();
      return result;
    }
    const listener = turn.assets?.planClaudeAsset(
      "loopback_listener",
      "127.0.0.1",
      "gemini",
    );
    const gateway = await messagesGateway(
      { ...bound, check, request: this.request },
      bound.activeSignal,
      "gemini",
    );
    try {
      listener?.("created", { address: gateway.base, pid: process.pid });
      const result = await runGemini(
        {
          ...turn,
          instanceId,
          onDelta: stream ? (delta) => stream.push(delta) : undefined,
          model: bound.model,
          key: gateway.token,
          gateway: gateway.base,
          signal: bound.activeSignal,
          check,
        },
        prompt,
      );
      check();
      if (!gateway.delivered()) throw new ProviderFailure("provider_response");
      stream?.finishAll();
      return result;
    } finally {
      await gateway.close();
      listener?.("removed");
    }
  }
  async codexWorker(
    ref: string,
    instance: string,
    prompt: string,
    signal: AbortSignal,
    bound?: import("../harness/worker.js").Bound,
  ) {
    if (
      !bound ||
      !this.scope ||
      this.scope.unassociated ||
      process.platform !== "win32" ||
      remoteAgent(ref) !== "codex" ||
      this.inventory.profile("codex")?.runtimeVersion !== "0.180.0"
    )
      throw new ProviderFailure("capability_unavailable");
    const binding = this.chatBinding(ref, signal, undefined, instance);
    const worker = {
      bound,
      verify: (path: string, version?: string) =>
        this.inventory.matchesExecutable(path, version),
    };
    const result = await runCodexRelay(
      { ...binding, request: this.request },
      this.scope,
      prompt,
      undefined,
      false,
      undefined,
      worker,
    );
    return result.text;
  }
  async respond(
    ref: string,
    prompt: string,
    signal: AbortSignal,
    publish?: PublishText,
    reasoningEffort?: ReasoningLevel,
    userConversation = false,
    chat?: RelayChat,
  ) {
    const bound = this.chatBinding(
      ref,
      signal,
      publish,
      chat?.permission.instanceId,
    );
    const agent = remoteAgent(ref);
    if (agent === "grok-build" || agent === "antigravity")
      throw new ProviderFailure("capability_unavailable");
    if (chat && (agent !== "codex" || !userConversation))
      throw new ProviderFailure("capability_unavailable");
    if (agent) {
      if (!this.scope || reasoningEffort)
        throw new ProviderFailure("capability_unavailable");
      if (agent === "codex") {
        const redaction =
          bound.onDelta &&
          new StreamRedaction((delta) => bound.onDelta?.(delta), bound.key);
        const onDelta = (delta: string) => redaction?.push(delta);
        const scope = {
          ...this.scope,
          disabledMcp: managedFor(this.managed(), ref)?.disabledMcp,
        };
        const binding = { ...bound, request: this.request };
        const verified = chat && {
          ...chat,
          verify: (path: string, version?: string) =>
            this.inventory.matchesExecutable(path, version),
        };
        const result = chat?.live
          ? await this.codexSessions.run(
              chat.live,
              () => {
                binding.check();
                verified?.check();
                return openCodexRelay(
                  scope,
                  bound.model,
                  true,
                  true,
                  verified?.verify,
                );
              },
              { binding, prompt, publish: onDelta, chat: verified },
            )
          : await runCodexRelay(
              binding,
              scope,
              prompt,
              onDelta,
              userConversation,
              verified,
            );
        redaction?.finishAll();
        return result;
      }
      const runtime =
        agent === "claude-code" ? claudeRuntime() : geminiRuntime();
      if (!runtime) throw new ProviderFailure("capability_unavailable");
      const turn = {
        ...this.scope,
        textOnly: true,
        onDelta: bound.onDelta,
        instanceId: runtime.profile.instanceId,
        mode: "approval-required" as const,
        plan: false,
        ask: (
          _tool: string,
          _summary: string,
          reply: (decision: "decline") => void,
        ) => reply("decline"),
      };
      const result =
        agent === "claude-code"
          ? await this.claude(
              ref,
              prompt,
              signal,
              { ...turn, supervised: () => {} },
              () => !signal.aborted,
            )
          : await this.gemini(
              ref,
              prompt,
              signal,
              { ...turn, activity: () => {}, check: bound.check },
              () => !signal.aborted,
            );
      return result;
    }
    if (bound.transport === "anthropic") {
      if (reasoningEffort) throw new ProviderFailure("capability_unavailable");
      const result = await messages(bound, prompt, this.request);
      bound.check();
      return result;
    }
    const response = await completionResult(
      bound.base,
      bound.key,
      bound.model,
      prompt,
      bound.activeSignal,
      this.request,
      bound.onDelta,
      bound.includeUsage,
      reasoningEffort,
    );
    bound.check();
    return response;
  }
  async handoff(ref: string, transfer: ToolHandoff, signal: AbortSignal) {
    return (await this.handoffResponse(ref, transfer, signal)).text;
  }
  async handoffResponse(
    ref: string,
    transfer: ToolHandoff,
    signal: AbortSignal,
  ) {
    if (remoteAgent(ref)) throw new ProviderFailure("capability_unavailable");
    const bound = this.chatBinding(ref, signal, transfer.onDelta);
    if (bound.transport === "anthropic")
      throw new ProviderFailure("capability_unavailable");
    const response = await readHandoff(
      bound.base,
      bound.key,
      bound.model,
      {
        ...transfer,
        onDelta: bound.onDelta,
        includeUsage: bound.includeUsage,
        onRead: (receipt) => {
          bound.check();
          transfer.onRead(receipt);
        },
      },
      bound.activeSignal,
      this.request,
    );
    bound.check();
    return response;
  }
  async command(cmd: ProviderCommand, known: (id: string) => boolean) {
    const error = (code: string) => ({
      ok: false,
      error: { code, message: code },
    });
    if (cmd.action === "cancel-check")
      return this.checks.cancel(cmd)
        ? { ok: true, providers: this.settings() }
        : error("binding_changed");
    if (this.pending || this.control.signal.aborted)
      return error("provider_busy");
    this.pending = true;
    try {
      if (cmd.action === "discover-local") {
        this.discovery = undefined;
        if (!this.discoverLocal)
          throw new ProviderFailure("provider_discovery_unavailable");
        const stations = this.localStations();
        let candidates: LocalProviderInfo[];
        try {
          candidates = await this.discoverLocal();
        } catch {
          candidates = [];
        }
        const assets = this.scope?.assets ?? this.discoveryAssets;
        if (
          this.control.signal.aborted ||
          !Array.isArray(candidates) ||
          (!candidates.length && !stations.length && !assets) ||
          candidates.length > 8 ||
          !candidates.every(isLocalProviderInfo) ||
          new Set(candidates.map((candidate) => candidate.id)).size !==
            candidates.length
        )
          throw new ProviderFailure("provider_discovery_failed");
        const acp = assets
          ? [
              await inspectAcp("antigravity", assets, this.control.signal),
              await inspectAcp("grok-build", assets, this.control.signal),
            ]
          : undefined;
        this.control.signal.throwIfAborted();
        if (
          !candidates.length &&
          !stations.length &&
          !acp?.some((item) => item.status !== "missing")
        )
          throw new ProviderFailure("provider_discovery_failed");
        const discoveryId = randomUUID();
        this.discovery = {
          id: discoveryId,
          candidates,
          stations,
          expiresAt: Date.now() + 5 * 60_000,
        };
        return {
          ok: true,
          providerDiscovery: {
            ...(acp ? { acp } : {}),
            discoveryId,
            candidates,
            ...(stations.length ? { stations } : {}),
          },
        };
      }
      if (cmd.action === "probe") {
        const baseUrl = providerUrl(cmd.baseUrl);
        if (
          !baseUrl ||
          redactSensitiveText(baseUrl) !== baseUrl ||
          (cmd.key.length >= 6 && baseUrl.includes(cmd.key))
        )
          throw new ProviderFailure("provider_invalid");
        let models: string[];
        try {
          models = await catalog(
            baseUrl,
            cmd.key,
            this.control.signal,
            this.request,
            undefined,
            cmd.transport === "anthropic" ? messagesHeaders(cmd.key) : {},
            undefined,
            cmd.transport === "anthropic" ? "anthropic" : "bearer",
          );
        } catch (e) {
          if (e instanceof ProviderFailure || e instanceof Retryable) throw e;
          throw new ProviderFailure("provider_network");
        }
        this.control.signal.throwIfAborted();
        return { ok: true, providerProbe: { models } };
      }
      const store = this.store();
      const state = store.read();
      if (cmd.action === "refresh" || cmd.action === "list")
        this.inventory.reset();
      if (cmd.action === "check-model" || cmd.action === "remove-model") {
        await this.checks.run(
          store,
          state.providers.find((p) => p.id === cmd.id),
          cmd,
          this.request,
          this.control.signal,
        );
        return { ok: true, providers: this.settings() };
      }
      if (cmd.action === "import-local") {
        const discovery = this.discovery;
        if (
          !discovery ||
          discovery.id !== cmd.discoveryId ||
          discovery.expiresAt <= Date.now()
        )
          throw new ProviderFailure("provider_discovery_expired");
        const sources = cmd.sources;
        const chosen = sources
          ? discovery.candidates.filter((item) => sources.includes(item.id))
          : discovery.candidates;
        if (sources && (!sources.length || chosen.length !== sources.length))
          throw new ProviderFailure("provider_invalid");
        // A partial import must not remove previously imported, unrelated sources.
        const retained = (state.localProviders ?? []).filter(
          (item) => !chosen.some((c) => c.id === item.id),
        );
        store.localProviders([...retained, ...chosen]);
        this.discovery = undefined;
        return { ok: true, providers: this.settings() };
      }
      if (cmd.action === "cleanup") store.cleanup();
      if (cmd.action === "main") {
        if (cmd.main !== "codex") {
          const selected = this.resolve(cmd.main);
          if (!selected) throw new ProviderFailure("model_not_available");
          store.key(selected.provider);
        }
        store.main(cmd.main, cmd.nativeModel);
      }
      if (cmd.action === "window") {
        const provider = state.providers.find((p) => p.id === cmd.id);
        if (!provider?.models.includes(cmd.model))
          throw new ProviderFailure("model_not_available");
        const meters = { ...provider.meters };
        const entry = { ...meters[cmd.model] };
        if (cmd.window === null) delete entry.manualWindow;
        else entry.manualWindow = cmd.window;
        if (Object.keys(entry).length) meters[cmd.model] = entry;
        else delete meters[cmd.model];
        const updated = { ...provider, meters };
        if (!isProviderInfo(updated))
          throw new ProviderFailure("provider_invalid");
        store.refresh(updated, provider);
      }
      if (cmd.action === "reasoning-efforts") {
        const provider = state.providers.find((item) => item.id === cmd.id);
        if (!provider || !provider.models.includes(cmd.model))
          throw new ProviderFailure("model_not_available");
        if (provider.transport === "anthropic" || provider.transport === "xai")
          throw new ProviderFailure("capability_unavailable");
        const reasoningEfforts = { ...provider.reasoningEfforts };
        if (cmd.capability) reasoningEfforts[cmd.model] = cmd.capability;
        else delete reasoningEfforts[cmd.model];
        const updated = {
          ...provider,
          ...(Object.keys(reasoningEfforts).length
            ? { reasoningEfforts }
            : { reasoningEfforts: undefined }),
        };
        if (!isProviderInfo(updated))
          throw new ProviderFailure("provider_invalid");
        store.refresh(updated, provider);
      }
      if (cmd.action === "classify") {
        const provider = state.providers.find((item) => item.id === cmd.id);
        if (!provider || !provider.models.includes(cmd.model))
          throw new ProviderFailure("model_not_available");
        store.classify(provider, cmd.model, cmd.agentId);
      }
      if (cmd.action === "managed") store.updateManaged(cmd.settings, known);
      if (cmd.action === "roles") {
        if (
          projectChatOnly(cmd.plan) ||
          projectChatOnly(cmd.exec) ||
          cmd.plan === "api:deepseek" ||
          (cmd.plan !== state.plan && cmd.plan && !known(cmd.plan)) ||
          (cmd.exec !== state.exec && cmd.exec && !known(cmd.exec))
        )
          throw new ProviderFailure("model_not_available");
        store.roles(cmd.plan, cmd.exec);
      }
      if (
        cmd.action === "refresh" ||
        cmd.action === "save" ||
        cmd.action === "remove"
      )
        await this.update(store, state, cmd);
      return { ok: true, providers: this.settings() };
    } catch (e) {
      return error(
        e instanceof ProviderFailure
          ? e.message
          : e instanceof Retryable
            ? "provider_rejected"
            : "provider_storage",
      );
    } finally {
      this.pending = false;
    }
  }

  private classifyModels(
    models: string[],
    existing?: import("@corax/protocol").ProviderInfo,
  ) {
    const classifications: NonNullable<
      import("@corax/protocol").ProviderInfo["modelAgents"]
    > = {};
    for (const model of models)
      classifications[model] =
        existing?.modelAgents?.[model] ?? classifyModelAgent(model);
    return classifications;
  }
  private async update(
    store: ProviderStore,
    state: ProviderSettings,
    cmd: Extract<ProviderCommand, { id?: string }>,
  ) {
    const old = state.providers.find((p) => p.id === cmd.id);
    if (cmd.id && !old) throw new ProviderFailure("provider_missing");
    const bound =
      old &&
      [state.main ?? "", state.plan, state.exec].some((ref) =>
        ref.startsWith(remoteRef(old.id, "")),
      );
    if (cmd.action === "remove" && old) {
      if (bound) throw new ProviderFailure("provider_bound");
      store.remove(old);
      return;
    }
    if (state.pending) throw new ProviderFailure("provider_cleanup");
    if (!old && state.providers.length >= 12)
      throw new ProviderFailure("provider_limit");
    const save = cmd.action === "save" ? cmd : undefined;
    const baseUrl = save ? providerUrl(save.baseUrl) : old?.baseUrl;
    const name = save?.name ?? old?.name;
    const transport = save ? save.transport : old?.transport;
    const source =
      save?.source ??
      (baseUrl === old?.baseUrl ? old?.routing?.source : undefined);
    if (
      save?.source &&
      (!this.discovery ||
        this.discovery.expiresAt <= Date.now() ||
        !this.discovery.stations.some(
          (item) => JSON.stringify(item) === JSON.stringify(save.source),
        ))
    )
      throw new ProviderFailure("provider_discovery_expired");
    if (
      !baseUrl ||
      !name ||
      redactSensitiveText(baseUrl) !== baseUrl ||
      redactSensitiveText(name) !== name
    )
      throw new ProviderFailure("provider_invalid");
    if (
      state.providers.some(
        (p) => p.id !== cmd.id && p.name.toLowerCase() === name.toLowerCase(),
      )
    )
      throw new ProviderFailure("provider_duplicate");
    if (
      !save?.key &&
      (old?.baseUrl !== baseUrl || old?.transport !== transport)
    )
      throw new ProviderFailure("provider_key_required");
    if (save?.key && bound) throw new ProviderFailure("provider_bound");
    const key = save?.key || (old && store.key(old));
    if (!key) throw new ProviderFailure("provider_key_required");
    if (
      name === key ||
      (key.length >= 6 && (name.includes(key) || baseUrl.includes(key)))
    )
      throw new ProviderFailure("provider_invalid");
    if (old && save && !save.key) {
      store.refresh(
        {
          ...old,
          name,
          routing:
            old.routing && source ? { ...old.routing, source } : old.routing,
        },
        old,
      );
      return;
    }
    const meters: Record<string, import("@corax/protocol").ModelMeter> =
      Object.create(null);
    let models: string[];
    try {
      models = await catalog(
        baseUrl,
        key,
        this.control.signal,
        this.request,
        undefined,
        transport === "anthropic" ? messagesHeaders(key) : {},
        (id, entry) => (meters[id] = entry),
        transport === "anthropic" ? "anthropic" : "bearer",
      );
      if (old && !save?.key)
        for (const model of models) {
          const manualWindow = old.meters?.[model]?.manualWindow;
          if (manualWindow) meters[model] = { ...meters[model], manualWindow };
        }
    } catch (e) {
      if (e instanceof ProviderFailure || e instanceof Retryable) throw e;
      throw new ProviderFailure("provider_network");
    }
    this.control.signal.throwIfAborted();
    const routing: ModelRouting = {
      version: 1,
      revision: randomUUID(),
      ...(source ? { source } : {}),
      checks:
        old?.routing && !save?.key
          ? old.routing.checks.map((item) =>
              models.includes(item.model)
                ? item
                : { ...item, status: "retired", agents: [] },
            )
          : [],
    };
    const provider = {
      routing,
      id: old && !save?.key ? old.id : randomUUID(),
      name,
      baseUrl,
      models,
      ...(transport ? { transport } : {}),
      modelAgents: this.classifyModels(
        models,
        old && old.baseUrl === baseUrl && old.transport === transport
          ? old
          : undefined,
      ),
      ...(old && !save?.key && old.reasoningEfforts
        ? {
            reasoningEfforts: Object.fromEntries(
              Object.entries(old.reasoningEfforts).filter(([model]) =>
                models.includes(model),
              ),
            ),
          }
        : {}),
      ...(Object.keys(meters).length ? { meters } : {}),
    };
    if (!isProviderInfo(provider))
      throw new ProviderFailure("provider_response");
    if (old && provider.id === old.id) store.refresh(provider, old);
    else store.replace(provider, key, old);
  }
}
