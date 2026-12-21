export type RunnerState = "connecting" | "ready" | "disconnected" | "error";

import {
  CORAX_PROTOCOL_VERSION,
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
  return import.meta.env.VITE_CORAX_RUNNER_URL ?? "/corax";
}

export class CoraxRunnerClient {
  private socket: WebSocket | undefined;
  private bootstrap:
    { port: number; token: string; workspace?: string } | undefined;
  private connectAbort: AbortController | undefined;
  private connectGeneration = 0;
  private connectPromise: Promise<void> | undefined;
  private readonly pending = new Map<string, PendingCommand>();
  private lastSequence = 0;
  private eventListener: ((event: CoraxEvent) => void) | undefined;
  private stateListener:
    ((state: RunnerState, detail?: string) => void) | undefined;

  onEvent(listener: (event: CoraxEvent) => void): void {
    this.eventListener = listener;
  }
  onState(listener: (state: RunnerState, detail?: string) => void): void {
    this.stateListener = listener;
  }
  get workspace(): string | undefined {
    return this.bootstrap?.workspace;
  }

  async connect(): Promise<void> {
    if (this.socket?.readyState === WebSocket.OPEN) return;
    if (this.connectPromise) return this.connectPromise;
    const generation = ++this.connectGeneration;
    this.connectAbort?.abort();
    const abort = new AbortController();
    this.connectAbort = abort;
    this.connectPromise = this.openConnection(generation, abort.signal).finally(
      () => {
        if (this.connectGeneration === generation)
          this.connectPromise = undefined;
      },
    );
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
    const bootstrap = (await response.json()) as {
      version?: unknown;
      protocolVersion?: unknown;
      port?: unknown;
      token?: unknown;
      workspace?: unknown;
      secretBearing?: unknown;
    };
    if (bootstrap.protocolVersion !== CORAX_PROTOCOL_VERSION)
      throw new Error("Runner protocol version is not supported");
    if (
      bootstrap.secretBearing !== true ||
      typeof bootstrap.port !== "number" ||
      !Number.isInteger(bootstrap.port) ||
      bootstrap.port < 1 ||
      bootstrap.port > 65_535 ||
      typeof bootstrap.token !== "string" ||
      !/^[a-f0-9]{48}$/.test(bootstrap.token)
    ) {
      throw new Error("Runner bootstrap response is incomplete");
    }
    if (
      bootstrap.workspace !== undefined &&
      typeof bootstrap.workspace !== "string"
    )
      throw new Error("Runner workspace path is invalid");
    if (signal.aborted || generation !== this.connectGeneration)
      throw new Error("Runner connection was superseded");
    this.bootstrap = {
      port: bootstrap.port,
      token: bootstrap.token,
      workspace: bootstrap.workspace as string | undefined,
    };
    const explicitUrl = import.meta.env.VITE_CORAX_RUNNER_URL;
    const wsUrl = explicitUrl
      ? explicitUrl.replace(/^http/, "ws").replace(/\/$/, "") + "/ws"
      : `ws://127.0.0.1:${bootstrap.port}/ws`;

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
      socket.onopen = () => {
        window.clearTimeout(timer);
        if (socket.protocol !== "corax.v1") {
          socket.close();
          reject(new Error("Runner did not negotiate the Corax protocol"));
          return;
        }
        this.stateListener?.("ready");
        resolve();
      };
      socket.onmessage = (message) => {
        if (this.socket === socket && generation === this.connectGeneration)
          this.handleMessage(message.data);
      };
      socket.onerror = () => {
        window.clearTimeout(timer);
        this.stateListener?.("error", "Runner socket error");
        reject(new Error("Runner socket error"));
      };
      socket.onclose = () => {
        window.clearTimeout(timer);
        if (this.socket === socket) {
          this.socket = undefined;
          this.stateListener?.("disconnected");
          for (const pending of this.pending.values())
            pending.reject(new Error("Runner disconnected"));
          this.pending.clear();
        }
      };
    });
  }

  disconnect(): void {
    this.connectGeneration += 1;
    this.connectAbort?.abort();
    this.connectAbort = undefined;
    this.connectPromise = undefined;
    this.socket?.close(1000, "Corax UI closed");
    this.socket = undefined;
    this.lastSequence = 0;
    for (const pending of this.pending.values()) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error("Runner disconnected"));
    }
    this.pending.clear();
  }

  async command(command: CoraxCommand): Promise<Result> {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN)
      throw new Error("Runner is not connected");
    const requestId = crypto.randomUUID();
    const result = new Promise<Result>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error("Runner command timed out"));
      }, 30_000);
      this.pending.set(requestId, { resolve, reject, timer });
    });
    this.socket.send(JSON.stringify({ requestId, command }));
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
      if (envelope.event.seq <= this.lastSequence) return;
      this.lastSequence = envelope.event.seq;
      this.eventListener?.(envelope.event);
      return;
    }
    if (isCoraxCommandResultEnvelope(envelope)) {
      const pending = this.pending.get(envelope.requestId);
      if (!pending) return;
      window.clearTimeout(pending.timer);
      this.pending.delete(envelope.requestId);
      pending.resolve(envelope as Result);
    }
  }
}
