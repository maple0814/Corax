import { setTimeout as delay } from "node:timers/promises";
import type { ChannelEntry, ChannelKind } from "@corax/protocol";
import { BotApi, type Call, type Incoming } from "./api.js";
import { access } from "./messages.js";
import { ChannelFailure, type ChannelStore, type Binding } from "./store.js";
import { subscribe, type Subscribe } from "./transport.js";
import { redactSensitiveText } from "../security/redaction.js";
export type Models = {
  available: (ref: string) => boolean;
  answer: (ref: string, text: string, signal: AbortSignal) => Promise<string>;
};
export function view(row: Binding): ChannelEntry {
  return {
    id: row.id,
    config: row.config,
    state: "offline",
    blockedUsers: [],
    blockedGroups: [],
  };
}
export class ChannelRuntime {
  private readonly pending = new WeakMap<ChannelEntry, number>();
  private readonly active = new Map<
    ChannelKind,
    { stop: AbortController; entry: ChannelEntry }
  >();
  constructor(
    private store: ChannelStore,
    private models: Models,
    private send: Call,
    private connect: Subscribe = subscribe,
  ) {}
  stop(kind?: ChannelKind) {
    for (const [k, run] of this.active) {
      if (kind && k !== kind) continue;
      this.active.delete(k);
      run.stop.abort();
    }
  }
  status(row: Binding) {
    const entry = this.active.get(row.config.kind)?.entry;
    if (entry?.id === row.id && row.config.enabled)
      return structuredClone(entry);
    return view(row);
  }
  restart(row: Binding) {
    const entry = this.active.get(row.config.kind)?.entry;
    if (entry && this.pending.get(entry))
      throw new ChannelFailure("channel_busy");
    this.start(row);
  }
  start(row: Binding) {
    const { kind, enabled } = row.config;
    this.stop(kind);
    if (!enabled) return;
    const stop = new AbortController();
    const entry = view(row);
    entry.state = "connecting";
    this.active.set(kind, { entry, stop });
    void this.run(entry, stop.signal).catch(() => {
      entry.state = "failed";
      entry.error = "channel_network";
    });
  }
  private async run(entry: ChannelEntry, signal: AbortSignal) {
    const { config } = entry;
    const since = Date.now() - 1000;
    let wait = 2000;
    const receive = this.receiver(entry, since, signal);
    while (!signal.aborted) {
      try {
        if (!this.models.available(config.model))
          throw new ChannelFailure("channel_model");
        const api = new BotApi(
          config,
          this.store.secret(entry),
          signal,
          this.send,
        );
        const bot = await api.verify();
        signal.throwIfAborted();
        await this.connect(
          api,
          bot,
          () => {
            if (entry.state !== "online") {
              entry.state = "online";
              delete entry.error;
            }
            wait = 2000;
          },
          (message) => {
            if (message) receive(api, message);
          },
        );
        if (!signal.aborted) throw new ChannelFailure("channel_network");
      } catch (error) {
        if (signal.aborted) return;
        entry.error =
          error instanceof ChannelFailure ? error.code : "channel_network";
        if (!["channel_network", "channel_limit"].includes(entry.error)) {
          entry.state = "failed";
          return;
        }
        entry.state = "retrying";
        await delay(wait, undefined, { signal });
        wait = Math.min(60000, wait * 2);
      }
    }
  }
  private receiver(entry: ChannelEntry, since: number, signal: AbortSignal) {
    const pending = () => this.pending.get(entry) ?? 0;
    let queue = Promise.resolve();
    let recent: number[] = [];
    return (api: BotApi, m: Incoming) => {
      if (signal.aborted) return;
      const decision = access(entry.config, m, since);
      if (decision === "skip") return;
      entry.lastMessage = Date.now();
      if (decision !== "allow") {
        const list = decision === "group" ? "blockedGroups" : "blockedUsers";
        entry[list] = [
          ...new Set([decision === "group" ? m.chat : m.user, ...entry[list]]),
        ].slice(0, 10);
        return;
      }
      recent = recent.filter((at) => Date.now() - at < 60000);
      if (pending() >= 8 || recent.length >= 20) {
        entry.error = "channel_limit";
        return;
      }
      try {
        if (!this.store.receive(entry, m.id)) return;
      } catch {
        entry.error = "channel_storage";
        throw new ChannelFailure("channel_storage");
      }
      recent.push(Date.now());
      this.pending.set(entry, pending() + 1);
      queue = queue
        .then(async () => {
          if (
            signal.aborted ||
            !this.store.current(entry.config.kind, entry.id)?.config.enabled
          )
            return;
          const answer = await this.models.answer(
            entry.config.model,
            redactSensitiveText(m.text.trim()),
            AbortSignal.any([signal, AbortSignal.timeout(90000)]),
          );
          if (
            signal.aborted ||
            !this.store.current(entry.config.kind, entry.id)?.config.enabled
          )
            return;
          try {
            await api.reply(m, redactSensitiveText(answer));
            delete entry.error;
          } catch {
            entry.error = "channel_send";
          }
        })
        .catch(() => {
          entry.error = "channel_model";
        })
        .finally(() => {
          this.pending.set(entry, pending() - 1);
        });
    };
  }
}
