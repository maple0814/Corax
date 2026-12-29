import { randomUUID } from "node:crypto";
import {
  isRemoteRef,
  providerUrl,
  remoteRef,
  isProviderInfo,
  type ProviderCommand,
  type ProviderSettings,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
import { Retryable } from "../harness/worker.js";
import { ProviderStore } from "./store.js";
import {
  catalog,
  completion,
  completionResult,
  ProviderFailure,
} from "./compatible.js";
import { readHandoff, type ToolHandoff } from "./handoff-tool.js";
import { nativeVault, type Vault } from "./credentials.js";
export class Providers {
  private db?: ProviderStore;
  private pending = false;
  private readonly control = new AbortController();
  constructor(
    private readonly history: string | undefined,
    private readonly vault: Vault = nativeVault,
    private readonly request = fetch,
    private readonly databasePath?: string,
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
    this.control.abort();
  }
  close() {
    this.stop();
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
    return completion(
      provider.baseUrl,
      this.store().key(provider),
      model,
      prompt,
      AbortSignal.any([signal, this.control.signal]),
      this.request,
    );
  }
  async respond(ref: string, prompt: string, signal: AbortSignal) {
    const selected = this.resolve(ref);
    if (!selected) throw new ProviderFailure("model_not_available");
    const { provider, model } = selected;
    const key = this.store().key(provider);
    const activeSignal = AbortSignal.any([signal, this.control.signal]);
    const response = await completionResult(
      provider.baseUrl,
      key,
      model,
      prompt,
      activeSignal,
      this.request,
    );
    activeSignal.throwIfAborted();
    const active = this.resolve(ref);
    if (
      active?.provider.baseUrl !== provider.baseUrl ||
      this.store().key(active.provider) !== key
    )
      throw new ProviderFailure("binding_changed");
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
    const selected = this.resolve(ref);
    if (!selected) throw new ProviderFailure("model_not_available");
    const { provider, model } = selected;
    const key = this.store().key(provider);
    const current = () => {
      const active = this.resolve(ref);
      if (
        active?.provider.baseUrl !== provider.baseUrl ||
        this.store().key(active.provider) !== key
      )
        throw new ProviderFailure("binding_changed");
    };
    const text = await readHandoff(
      provider.baseUrl,
      key,
      model,
      {
        ...transfer,
        onRead: (receipt) => {
          current();
          transfer.onRead(receipt);
        },
      },
      AbortSignal.any([signal, this.control.signal]),
      this.request,
    );
    current();
    return text;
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
      if (cmd.action === "cleanup") store.cleanup();
      if (cmd.action === "main") {
        if (cmd.main !== "codex") {
          const selected = this.resolve(cmd.main);
          if (!selected) throw new ProviderFailure("model_not_available");
          store.key(selected.provider);
        }
        store.main(cmd.main);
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
    if (!save?.key && old?.baseUrl !== baseUrl)
      throw new ProviderFailure("provider_key_required");
    if (save?.key && bound) throw new ProviderFailure("provider_bound");
    const key = save?.key || (old && store.key(old));
    if (!key) throw new ProviderFailure("provider_key_required");
    if (
      name === key ||
      (key.length >= 6 && (name.includes(key) || baseUrl.includes(key)))
    )
      throw new ProviderFailure("provider_invalid");
    let models: string[];
    try {
      models = await catalog(baseUrl, key, this.control.signal, this.request);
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
    };
    if (!isProviderInfo(provider))
      throw new ProviderFailure("provider_response");
    if (old && provider.id === old.id) store.refresh(provider);
    else store.replace(provider, key, old);
  }
}
