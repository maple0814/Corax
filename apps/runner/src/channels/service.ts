import {
  emptyChannel,
  isChannelCommand,
  type ChannelResult,
  type ChannelCommand,
  type ChannelConfig,
} from "@corax/protocol";
import { ChannelFailure, type ChannelStore } from "./store.js";
import { ChannelRuntime, type Models } from "./runtime.js";
import { BotApi, call, type Call } from "./api.js";
import { Registration } from "./registration.js";
import type { Subscribe } from "./transport.js";
export class Channels {
  private readonly controller = new AbortController();
  private readonly registration: Registration;
  private readonly runtime: ChannelRuntime;
  private busy = false;
  constructor(
    private store: ChannelStore,
    private models: Models,
    private send: Call = call,
    subscribe?: Subscribe,
  ) {
    this.runtime = new ChannelRuntime(store, models, send, subscribe);
    this.registration = new Registration(send, this.controller.signal);
  }
  restore() {
    for (const row of this.store.rows())
      if (row.phase === "active" && row.config.enabled) this.runtime.start(row);
  }
  stop() {
    this.controller.abort();
    this.registration.cancel();
    this.runtime.stop();
  }
  private snapshot(action: ChannelCommand["action"]): ChannelResult {
    const rows = this.store.rows();
    return {
      version: 1,
      action,
      pending: rows.some((r) => r.phase !== "active"),
      entries: rows
        .filter((r) => r.phase === "active")
        .map((r) => this.runtime.status(r)),
    };
  }
  async command(cmd: ChannelCommand) {
    const error = (code: string) => ({
      ok: false as const,
      error: { code, message: code },
    });
    if (!isChannelCommand(cmd)) return error("channel_invalid");
    if (this.controller.signal.aborted) return error("channel_stale");
    if (this.busy && cmd.action !== "list" && cmd.action !== "cancel")
      return error("channel_busy");
    const owns = cmd.action !== "list" && cmd.action !== "cancel";
    if (owns) this.busy = true;
    try {
      const extra = await this.apply(cmd);
      const channels = { ...this.snapshot(cmd.action), ...extra };
      return { ok: true as const, channels };
    } catch (e) {
      return error(e instanceof ChannelFailure ? e.code : "channel_storage");
    } finally {
      if (owns) this.busy = false;
    }
  }
  private async save(config: ChannelConfig, secret: string, expected: string) {
    if (config.enabled && !this.models.available(config.model))
      throw new ChannelFailure("channel_model");
    this.controller.signal.throwIfAborted();
    const row = this.store.replace(config, secret, expected);
    this.runtime.start(row);
    try {
      this.store.cleanup();
    } catch (e) {
      // Activation already committed. Report the old account as pending, not a failed save.
      if (!(e instanceof ChannelFailure && e.code === "channel_cleanup"))
        throw e;
    }
  }
  private async apply(
    cmd: ChannelCommand,
  ): Promise<Pick<ChannelResult, "users" | "challenge">> {
    const signal = this.controller.signal;
    switch (cmd.action) {
      case "list":
        return {};
      case "cleanup":
        this.store.cleanup();
        return {};
      case "begin":
        this.store.current(cmd.kind, "");
        await this.registration.begin(cmd.kind, cmd.attempt);
        return {};
      case "cancel":
        this.registration.cancel(cmd.attempt);
        return {};
      case "poll": {
        const result = await this.registration.poll(cmd.kind, cmd.attempt);
        if (result.challenge) return { challenge: result.challenge };
        await this.save(result.config, result.secret, "");
        return {};
      }
      case "restart":
      case "disable":
      case "remove": {
        const old = this.store.current(cmd.kind, cmd.expected);
        if (!old) throw new ChannelFailure("channel_stale");
        if (cmd.action === "restart") {
          this.runtime.restart(old);
          return {};
        }
        if (cmd.action === "disable") {
          this.store.disable(old);
          this.runtime.stop(cmd.kind);
        } else {
          this.runtime.stop(cmd.kind);
          this.store.remove(old);
        }
        return {};
      }
      case "test":
      case "detect":
      case "save": {
        const config =
          cmd.action === "detect" ? emptyChannel("telegram") : cmd.config;
        const old = this.store.current(config.kind, cmd.expected);
        if (!cmd.secret && (!old || old.config.appId !== config.appId))
          throw new ChannelFailure("channel_invalid");
        const secret = cmd.secret || (old && this.store.secret(old));
        if (!secret) throw new ChannelFailure("channel_vault");
        const api = new BotApi(config, secret, signal, this.send);
        if (cmd.action === "detect") {
          if (old?.config.enabled) throw new ChannelFailure("channel_busy");
          return { users: await api.detect() };
        }
        await api.verify();
        if (cmd.action === "save")
          await this.save(config, secret, cmd.expected);
        return {};
      }
    }
  }
}
