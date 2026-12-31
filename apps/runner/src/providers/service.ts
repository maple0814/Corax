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
    expiresAt: number;
  };
  private readonly control = new AbortController();
  constructor(
    private readonly history: string | undefined,
    private readonly vault: Vault = nativeVault,
    private readonly request = fetch,
    private readonly databasePath?: string,
    private readonly discoverLocal?: () => Promise<LocalProviderInfo[]>,
  ) {}
  private store() {
    const source = this.history ?? this.databasePath;
    if (!source) throw new ProviderFailure("provider_storage");
    return (this.db ??= new ProviderStore(
      source,
      this.vault,
      this.databasePath,
    ));
  }
  settings() {
    return this.store().read();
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
    this.discovery = undefined;
    this.db?.close();
    this.db = undefined;
  }
  resolve(ref: string) {
    if (!isRemoteRef(ref)) return;
    const provider = this.settings().providers.find(
      (p) => p.id === ref.slice(7, 43),
    );
    const model = ref.slice(44);
    if (provider?.models.includes(model)) return { provider, model, ref };
  }
  async generate(ref: string, prompt: string, signal: AbortSignal) {
    const selected = this.resolve(ref);
    if (!selected) throw new ProviderFailure("model_not_available");
    const { provider, model } = selected;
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
  private chatBinding(ref: string, signal: AbortSignal, publish?: PublishText) {
    const selected = this.resolve(ref);
    if (!selected) throw new ProviderFailure("model_not_available");
    const { provider, model } = selected;
    const key = this.store().key(provider);
    const activeSignal = AbortSignal.any([signal, this.control.signal]);
    const check = () => {
      activeSignal.throwIfAborted();
      const active = this.resolve(ref);
      if (
        active?.provider.baseUrl !== provider.baseUrl ||
        active.provider.transport !== provider.transport ||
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
      check,
      onDelta,
      includeUsage:
        provider.meters?.[model]?.includeUsage ??
        provider.transport === undefined,
    };
  }
  async claude(
    ref: string,
    prompt: string,
    signal: AbortSignal,
    turn: ClaudeTurn,
    current: () => boolean,
  ) {
    const bound = this.chatBinding(ref, signal);
    if (!supportsClaudeGateway(bound.transport))
      throw new ProviderFailure("capability_unavailable");
    const check = () => {
      bound.check();
      if (!current()) throw new ProviderFailure("binding_changed");
    };
    const result = await runClaude(
      { ...bound, check, request: this.request },
      turn,
      prompt,
    );
    check();
    return result;
  }
  async gemini(
    ref: string,
    prompt: string,
    signal: AbortSignal,
    turn: Omit<GeminiTurn, "model" | "key" | "signal">,
    current: () => boolean,
  ) {
    const bound = this.chatBinding(ref, signal);
    if (bound.transport !== "gemini")
      throw new ProviderFailure("capability_unavailable");
    const check = () => {
      bound.check();
      if (!current()) throw new ProviderFailure("binding_changed");
    };
    check();
    const result = await runGemini(
      {
        ...turn,
        model: bound.model,
        key: bound.key,
        signal: bound.activeSignal,
        check,
      },
      prompt,
    );
    check();
    return result;
  }
  async respond(
    ref: string,
    prompt: string,
    signal: AbortSignal,
    publish?: PublishText,
    reasoningEffort?: ReasoningLevel,
  ) {
    const bound = this.chatBinding(ref, signal, publish);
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
    if (this.pending || this.control.signal.aborted)
      return error("provider_busy");
    this.pending = true;
    try {
      if (cmd.action === "discover-local") {
        this.discovery = undefined;
        if (!this.discoverLocal)
          throw new ProviderFailure("provider_discovery_unavailable");
        let candidates: LocalProviderInfo[];
        try {
          candidates = await this.discoverLocal();
        } catch {
          throw new ProviderFailure("provider_discovery_failed");
        }
        if (
          this.control.signal.aborted ||
          !Array.isArray(candidates) ||
          candidates.length === 0 ||
          candidates.length > 8 ||
          !candidates.every(isLocalProviderInfo) ||
          new Set(candidates.map((candidate) => candidate.id)).size !==
            candidates.length
        )
          throw new ProviderFailure("provider_discovery_failed");
        const discoveryId = randomUUID();
        this.discovery = {
          id: discoveryId,
          candidates,
          expiresAt: Date.now() + 5 * 60_000,
        };
        return {
          ok: true,
          providerDiscovery: { discoveryId, candidates },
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
        return { ok: true, providers: store.read() };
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
        store.refresh(updated);
      }
      if (cmd.action === "reasoning-efforts") {
        const provider = state.providers.find((item) => item.id === cmd.id);
        if (!provider || !provider.models.includes(cmd.model))
          throw new ProviderFailure("model_not_available");
        if (provider.transport === "anthropic")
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
        store.refresh(updated);
      }
      if (cmd.action === "classify") {
        const provider = state.providers.find((item) => item.id === cmd.id);
        if (!provider || !provider.models.includes(cmd.model))
          throw new ProviderFailure("model_not_available");
        store.classify(provider, cmd.model, cmd.agentId);
      }
      if (cmd.action === "roles") {
        if (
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
      return { ok: true, providers: store.read() };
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
    const provider = {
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
    if (old && provider.id === old.id) store.refresh(provider);
    else store.replace(provider, key, old);
  }
}
