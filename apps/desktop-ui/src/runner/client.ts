export type RunnerState = "connecting" | "ready" | "disconnected" | "error";

import { invoke } from "@tauri-apps/api/core";
import {
  CORAX_PROTOCOL_VERSION,
  isBootstrap,
  isRunnerReady,
  isCoraxCommandResultEnvelope,
  isCoraxEvent,
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
  type CoraxEvent,
} from "@corax/protocol";

type Result = CoraxCommandResultEnvelope;
type PendingCommand = {
  resolve: (result: Result) => void;
  reject: (error: Error) => void;
  timer: number;
};

function runnerBaseUrl(): string {
  return "/corax";
}
export const packaged = Boolean(import.meta.env?.PROD);

export class CoraxRunnerClient {
  retained = 0;
  private socket: WebSocket | undefined;
  private bootstrap:
    { workspace: string; codexVersion: string; instanceId: string } | undefined;
  private connectAbort: AbortController | undefined;
  private connectGeneration = 0;
  private connectPromise: Promise<void> | undefined;
  private readonly pending = new Map<string, PendingCommand>();
  private replay?: { queue: CoraxEvent[]; overflow: boolean };
  private eventListener:
    ((event: CoraxEvent, historical: boolean) => void) | undefined;
  private stateListener:
    ((state: RunnerState, detail?: string) => void) | undefined;

  onEvent(listener: (event: CoraxEvent, historical: boolean) => void): void {
    this.eventListener = listener;
  }
  onState(listener: (state: RunnerState, detail?: string) => void): void {
    this.stateListener = listener;
  }
  get workspace(): string | undefined {
    return this.bootstrap?.workspace;
  }

  get codexVersion(): string | undefined {
    return this.bootstrap?.codexVersion;
  }
  get instanceId(): string | undefined {
    return this.bootstrap?.instanceId;
  }
  async connect(): Promise<void> {
    if (this.connectPromise) return this.connectPromise;
    if (this.socket?.readyState === WebSocket.OPEN && this.bootstrap) return;
    const generation = ++this.connectGeneration;
    this.connectAbort?.abort();
    const abort = new AbortController();
    this.connectAbort = abort;
    this.connectPromise = this.openConnection(generation, abort.signal)
      .catch((error: unknown) => {
        if (generation === this.connectGeneration && !abort.signal.aborted)
          this.stateListener?.(
            "error",
            error instanceof Error ? error.message : undefined,
          );
        throw error;
      })
      .finally(() => {
        if (this.connectGeneration === generation)
          this.connectPromise = undefined;
      });
    return this.connectPromise;
  }

  private async openConnection(
    generation: number,
    signal: AbortSignal,
  ): Promise<void> {
    this.stateListener?.("connecting");
    const deadline = Date.now() + 8_000;
    let response: Response | undefined;
    let lastError: Error | undefined;
    if (packaged) {
      const bootstrap = await invoke<unknown>("runner_bootstrap");
      if (!isBootstrap(bootstrap))
        throw new Error("unsupported_protocol_version");
      await this.openWebSocket(generation, signal, bootstrap);
      return;
    }
    while (!response && Date.now() < deadline) {
      if (signal.aborted || generation !== this.connectGeneration)
        throw new Error("Runner connection was superseded");
      try {
        const candidate = await fetch(`${runnerBaseUrl()}/bootstrap`, {
          headers: { Accept: "application/json" },
          signal,
        });
        if (candidate.ok) response = candidate;
        else if (candidate.status === 403 || candidate.status === 401)
          throw new Error(`Runner bootstrap failed (${candidate.status})`);
        else
          lastError = new Error(
            `Runner bootstrap failed (${candidate.status})`,
          );
      } catch (error) {
        if (signal.aborted || generation !== this.connectGeneration)
          throw new Error("Runner connection was superseded", { cause: error });
        if (
          error instanceof Error &&
          /Runner bootstrap failed \((401|403)\)/.test(error.message)
        )
          throw error;
        lastError =
          error instanceof Error ? error : new Error("Runner bootstrap failed");
      }
      if (!response)
        await new Promise((resolve) => window.setTimeout(resolve, 250));
    }
    if (!response)
      throw lastError ?? new Error("Timed out waiting for Corax Runner");
    const bootstrap: unknown = await response.json();
    if (!isBootstrap(bootstrap))
      throw new Error("unsupported_protocol_version");
    if (signal.aborted || generation !== this.connectGeneration)
      throw new Error("connection_superseded");
    await this.openWebSocket(generation, signal, bootstrap);
  }

  private async openWebSocket(
    generation: number,
    signal: AbortSignal,
    bootstrap: import("@corax/protocol").Bootstrap,
  ): Promise<void> {
    if (signal.aborted || generation !== this.connectGeneration)
      throw new Error("connection_superseded");
    this.bootstrap = undefined;
    const wsUrl = `ws://127.0.0.1:${bootstrap.port}/ws`;

    await new Promise<void>((resolve, reject) => {
      const socket = new WebSocket(wsUrl, [
        "corax.v1",
        `corax.auth.${bootstrap.token}`,
      ]);
      this.socket = socket;
      const timer = window.setTimeout(() => {
        socket.close();
        reject(new Error("Timed out connecting to Corax Runner"));
      }, 5000);
      const abortConnection = () => {
        window.clearTimeout(timer);
        socket.close();
        reject(new Error("Runner connection was superseded"));
      };
      signal.addEventListener("abort", abortConnection, { once: true });
      let verified = false;
      socket.onmessage = (message) => {
        if (
          this.socket !== socket ||
          generation !== this.connectGeneration ||
          signal.aborted
        )
          return;
        if (verified) return this.handleMessage(message.data);
        window.clearTimeout(timer);
        let ready: unknown;
        try {
          ready = JSON.parse(message.data);
        } catch {
          ready = undefined;
        }
        if (socket.protocol !== "corax.v1" || !isRunnerReady(ready)) {
          this.socket = undefined;
          socket.close();
          reject(new Error("unsupported_protocol_version"));
          return;
        }
        verified = true;
        this.retained = bootstrap.retained ?? 0;
        this.bootstrap = {
          workspace: bootstrap.workspace,
          codexVersion: bootstrap.codexVersion,
          instanceId: bootstrap.instanceId,
        };
        this.replay = { queue: [], overflow: false };
        this.stateListener?.("ready");
        resolve();
      };
      socket.onerror = () => {
        window.clearTimeout(timer);
        if (this.socket === socket)
          this.stateListener?.("error", "Runner socket error");
        reject(new Error("Runner socket error"));
      };
      socket.onclose = () => {
        window.clearTimeout(timer);
        reject(new Error("Runner disconnected"));
        if (this.socket === socket) {
          this.socket = undefined;
          this.bootstrap = undefined;
          this.retained = 0;
          this.stateListener?.("disconnected");
          this.replay = undefined;
          for (const pending of this.pending.values()) {
            window.clearTimeout(pending.timer);
            pending.reject(new Error("Runner disconnected"));
          }
          this.pending.clear();
        }
      };
    });
  }

  disconnect(): void {
    this.retained = 0;
    this.bootstrap = undefined;
    this.connectGeneration += 1;
    this.connectAbort?.abort();
    this.connectAbort = undefined;
    this.connectPromise = undefined;
    this.socket?.close(1000, "Corax UI closed");
    this.socket = undefined;
    this.replay = undefined;
    for (const pending of this.pending.values()) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error("Runner disconnected"));
    }
    this.pending.clear();
  }

  async command(command: CoraxCommand): Promise<Result> {
    if (
      !this.bootstrap ||
      !this.socket ||
      this.socket.readyState !== WebSocket.OPEN
    )
      throw new Error("Runner is not connected");
    const requestId = crypto.randomUUID();
    const result = new Promise<Result>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error("Runner command timed out"));
      }, 30_000);
      this.pending.set(requestId, { resolve, reject, timer });
    });
    try {
      this.socket.send(
        JSON.stringify({ version: CORAX_PROTOCOL_VERSION, requestId, command }),
      );
    } catch {
      const pending = this.pending.get(requestId);
      if (pending) {
        window.clearTimeout(pending.timer);
        pending.reject(new Error("Runner disconnected"));
      }
      this.pending.delete(requestId);
    }
    return result;
  }

  private handleMessage(raw: unknown): void {
    if (typeof raw !== "string") return;
    let message: unknown;
    try {
      message = JSON.parse(raw) as unknown;
    } catch {
      this.stateListener?.("error", "Runner sent invalid JSON");
      return;
    }
    if (!message || typeof message !== "object" || Array.isArray(message))
      return;
    const envelope = message as Record<string, unknown>;
    if (envelope.kind === "event") {
      if (!isCoraxEvent(envelope.event)) {
        this.stateListener?.("error", "Runner sent an unsupported Corax event");
        return;
      }
      if (this.replay) {
        if (this.replay.queue.length >= 2048) this.replay.overflow = true;
        else this.replay.queue.push(envelope.event);
      } else this.eventListener?.(envelope.event, false);
      return;
    }
    if (isCoraxCommandResultEnvelope(envelope)) {
      const pending = this.pending.get(envelope.requestId);
      if (!pending) return;
      window.clearTimeout(pending.timer);
      this.pending.delete(envelope.requestId);
      pending.resolve(envelope);
    } else if (envelope.kind === "result" || envelope.kind === "error") {
      this.stateListener?.("error", "unsupported_protocol_version");
    }
  }

  async restoreSession(sessionId?: string, lastSeq = 0): Promise<void> {
    const replay = (this.replay ??= { queue: [], overflow: false });
    let cursor = lastSeq;
    if (sessionId) {
      for (let page = 0; ; page++) {
        if (page >= 128 || replay.overflow)
          throw new Error("event_replay_incomplete");
        const result = await this.command({
          type: "session.replay",
          sessionId,
          lastSeq: cursor,
        });
        if (
          this.replay !== replay ||
          !result.ok ||
          result.sessionId !== sessionId ||
          !result.events ||
          result.events.some(
            (event) => event.sessionId !== sessionId || event.seq <= cursor,
          )
        )
          throw new Error("event_replay_incomplete");
        for (const event of result.events) this.eventListener?.(event, true);
        cursor = result.events.at(-1)?.seq ?? cursor;
        if (result.replayComplete) break;
        if (!result.events.length) throw new Error("event_replay_incomplete");
      }
    }
    if (replay.overflow || this.replay !== replay)
      throw new Error("event_replay_incomplete");
    this.replay = undefined;
    for (const event of replay.queue)
      if (
        event.type === "runner.exited" ||
        event.sessionId !== sessionId ||
        event.seq > cursor
      )
        this.eventListener?.(event, false);
  }
}
