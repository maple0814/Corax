import type { RuntimeResource, CliAgent } from "@corax/protocol";
import { randomUUID } from "node:crypto";
import { ProviderFailure } from "./compatible.js";

export type SessionTurn = {
  idleMs?: number;
  sessionId: string;
  turnId: string;
  identity: string;
  generation?: string;
};
export type NativeSession<Input, Output> = {
  alive(): boolean;
  send(input: Input): Promise<Output>;
  close(): Promise<void>;
};
type Entry<Input, Output> = {
  startedAt: number;
  idleMs: number;
  generation: string;
  identity: string;
  latest: string;
  idleSince?: number;
  timer?: NodeJS.Timeout;
  driver?: NativeSession<Input, Output>;
};

// One slot per conversation. Never replace a busy slot, including while opening or closing.
export class LiveSessions<Input, Output> {
  private readonly slots = new Map<string, Entry<Input, Output>>();
  private readonly closing = new Map<string, Promise<void>>();
  private readonly failed = new Set<string>();
  private stopped = false;
  private readonly retiring = new Map<
    string,
    Pick<RuntimeResource, "generation" | "startedAt">
  >();
  resource(id: string, kind: CliAgent): RuntimeResource | undefined {
    const entry = this.slots.get(id);
    if (!entry) {
      const previous = this.retiring.get(id);
      if (previous)
        return {
          ...previous,
          kind,
          state: this.failed.has(id) ? "blocked" : "closing",
        };
      return;
    }
    return {
      kind,
      generation: entry.generation,
      startedAt: entry.startedAt,
      state: !entry.driver
        ? "starting"
        : entry.idleSince === undefined
          ? "running"
          : "idle",
      ...(entry.idleSince === undefined
        ? {}
        : { expiresAt: entry.idleSince + entry.idleMs }),
    };
  }
  async releaseIdle(id: string, generation: string) {
    const entry = this.slots.get(id);
    if (
      !entry ||
      entry.generation !== generation ||
      entry.idleSince === undefined
    )
      throw new ProviderFailure("binding_changed");
    await this.release(id);
  }
  constructor(
    private readonly limit = 4,
    private readonly ttl = 300_000,
    private readonly now = Date.now,
  ) {}

  status(id: string) {
    return {
      held: this.slots.has(id) || this.closing.has(id),
      blocked: this.failed.has(id),
    };
  }
  lookup(id: string, identity: string, previous?: string) {
    const entry = this.slots.get(id);
    if (
      !this.failed.size &&
      !this.stopped &&
      entry &&
      entry.identity === identity &&
      entry.latest === previous &&
      entry.idleSince !== undefined &&
      this.now() - entry.idleSince < entry.idleMs &&
      entry.driver?.alive()
    )
      return entry.generation;
  }
  async release(id: string) {
    const pending = this.closing.get(id);
    if (pending) return pending;
    const entry = this.slots.get(id);
    if (!entry) return;
    if (entry.idleSince === undefined)
      throw new ProviderFailure("provider_busy");
    clearTimeout(entry.timer);
    this.retiring.set(id, {
      startedAt: entry.startedAt,
      generation: entry.generation,
    });
    this.slots.delete(id);
    const done = Promise.resolve()
      .then(() => entry.driver?.close())
      .catch(() => {
        this.failed.add(id);
        throw new ProviderFailure("provider_cleanup");
      })
      .finally(() => {
        this.closing.delete(id);
        if (!this.failed.has(id)) this.retiring.delete(id);
      });
    this.closing.set(id, done);
    return done;
  }
  async drain() {
    this.stopped = true;
    await Promise.allSettled([
      ...this.closing.values(),
      ...Array.from(this.slots.keys(), (id) => this.release(id)),
    ]);
    if (this.failed.size || this.slots.size || this.closing.size)
      throw Error("runner_shutdown_incomplete");
  }
  private oldest() {
    let first: string | undefined;
    let at = Infinity;
    for (const [id, entry] of this.slots) {
      if (entry.idleSince === undefined || entry.idleSince >= at) continue;
      first = id;
      at = entry.idleSince;
    }
    return first;
  }
  private async reserve(turn: SessionTurn) {
    const { sessionId: id, identity, turnId, generation } = turn;
    if (generation) {
      const entry = this.slots.get(id);
      if (!entry || this.lookup(id, identity, entry.latest) !== generation)
        throw new ProviderFailure("binding_changed");
      clearTimeout(entry.timer);
      entry.idleSince = undefined;
      entry.generation = randomUUID();
      entry.latest = turnId;
      return entry;
    }
    await this.release(id);
    while (this.slots.size + this.closing.size >= this.limit) {
      const evict = this.oldest();
      if (!evict) throw new ProviderFailure("provider_busy");
      await this.release(evict);
    }
    if (
      this.failed.size ||
      this.stopped ||
      this.slots.has(id) ||
      this.closing.has(id)
    )
      throw new ProviderFailure("provider_busy");
    const entry: Entry<Input, Output> = {
      startedAt: this.now(),
      idleMs: turn.idleMs ?? this.ttl,
      generation: randomUUID(),
      identity,
      latest: turnId,
    };
    this.slots.set(id, entry);
    return entry;
  }
  async run(
    turn: SessionTurn,
    open: () => Promise<NativeSession<Input, Output>>,
    input: Input,
  ) {
    const entry = await this.reserve(turn);
    try {
      entry.driver ??= await open();
      const output = await entry.driver.send(input);
      entry.idleSince = this.now();
      if (this.stopped || !entry.driver.alive())
        await this.release(turn.sessionId);
      else
        entry.timer = setTimeout(() => {
          if (
            this.slots.get(turn.sessionId) === entry &&
            entry.latest === turn.turnId &&
            entry.idleSince !== undefined
          )
            void this.release(turn.sessionId).catch(() => {});
        }, entry.idleMs).unref();
      return output;
    } catch (error) {
      entry.idleSince = this.now();
      await this.release(turn.sessionId);
      throw error;
    }
  }
}
