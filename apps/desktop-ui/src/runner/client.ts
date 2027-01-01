export type RunnerState = "connecting" | "ready" | "disconnected" | "error";

import { SessionStream } from "./session-stream.js";
import { sameProject, selectedWorkspace } from "./workspace.js";
import { invoke } from "@tauri-apps/api/core";
import {
  CORAX_PROTOCOL_VERSION,
  isBootstrap,
  isRunnerReady,
  isCoraxCommandResultEnvelope,
  isCoraxEvent,
  matchesResultTarget,
  type ResultTarget,
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
  type CoraxEvent,
} from "@corax/protocol";

type Result = CoraxCommandResultEnvelope;
type PendingCommand = {
  target: ResultTarget;
  resolve: (result: Result) => void;
  reject: (error: Error) => void;
  timer: number;
};

function runnerBaseUrl(): string {
  return "/corax";
}
export const packaged = Boolean(import.meta.env?.PROD);

export class CoraxRunnerClient {
  constructor(readonly projectSlot?: import("./workspace.js").OpenProject) {}
  retained = 0;
  private socket: WebSocket | undefined;
  private bootstrap:
    | {
        workspace: string;
        codexVersion: string;
        instanceId: string;
        scope?: "corax" | "workspace" | "unassociated";
      }
    | undefined;
  private connectAbort: AbortController | undefined;
  private connectGeneration = 0;
  private connectPromise: Promise<void> | undefined;
  private selectedProject?: string;
  private expectUnassociated = false;
  // Keep only the last shell-confirmed identity across a lost socket, never its token.
  private reconnectTarget?: { workspace: string; instanceId: string };
  private readonly pending = new Map<string, PendingCommand>();
  private stream?: SessionStream;
  private replaying = false;
  private replayListener?: (reading: boolean) => void;
  private eventListener:
    | ((event: CoraxEvent, historical: boolean, direct: boolean) => void)
    | undefined;
  private stateListener:
    ((state: RunnerState, detail?: string) => void) | undefined;

  onEvent(
    listener: (event: CoraxEvent, historical: boolean, direct: boolean) => void,
  ): void {
    this.eventListener = listener;
  }
  onState(listener: (state: RunnerState, detail?: string) => void): void {
    this.stateListener = listener;
  }
  onReplayChange(listener: (reading: boolean) => void) {
    this.replayListener = listener;
    listener(this.replaying);
    return () => {
      if (this.replayListener === listener) this.replayListener = undefined;
    };
  }
  private setReplaying(reading: boolean) {
    if (reading === this.replaying) return;
    this.replaying = reading;
    this.replayListener?.(reading);
  }
  // Internal binding for history verification, including the managed cwd.
  get workspace(): string | undefined {
    return this.bootstrap?.scope === "corax"
      ? undefined
      : this.bootstrap?.workspace;
  }

  get providerScopeReady(): boolean {
    return this.bootstrap?.scope === "corax";
  }

  get unassociated(): boolean {
    return this.bootstrap?.scope === "unassociated";
  }

  async startUnassociatedConversation(): Promise<void> {
    if (this.projectSlot) throw Error("workspace_selection_failed");
    const path = selectedWorkspace(
      await invoke<unknown>("start_unassociated_conversation"),
    );
    this.selectedProject = path;
    this.expectUnassociated = true;
    this.reconnectTarget = undefined;
  }

  get codexVersion(): string | undefined {
    return this.bootstrap?.codexVersion;
  }
  get instanceId(): string | undefined {
    return this.bootstrap?.instanceId;
  }
  connectionGuard() {
    const socket = this.socket;
    const generation = this.connectGeneration;
    return () =>
      !!socket &&
      socket === this.socket &&
      socket.readyState === WebSocket.OPEN &&
      generation === this.connectGeneration &&
      !!this.bootstrap;
  }
  async chooseWorkspace(): Promise<unknown> {
    return invoke<unknown>("choose_workspace");
  }
  async connect(selected?: string, reconnect = false): Promise<void> {
    if (this.connectPromise) return this.connectPromise;
    if (selected) {
      this.selectedProject = selected;
      this.expectUnassociated = false;
      this.reconnectTarget = undefined;
    }
    if (this.socket?.readyState === WebSocket.OPEN && this.bootstrap) return;
    const generation = ++this.connectGeneration;
    this.connectAbort?.abort();
    const abort = new AbortController();
    this.connectAbort = abort;
    this.connectPromise = this.openConnection(
      generation,
      abort.signal,
      reconnect,
    )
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
    reconnect: boolean,
  ): Promise<void> {
    this.stateListener?.("connecting");
    const target = reconnect ? this.reconnectTarget : undefined;
    if (this.projectSlot) {
      const { key, path } = this.projectSlot;
      const bootstrap = await invoke<unknown>("project_bootstrap", {
        key,
        previous: target?.instanceId ?? null,
      });
      if (
        !isBootstrap(bootstrap) ||
        bootstrap.scope !== "workspace" ||
        !sameProject(path, bootstrap.workspace) ||
        bootstrap.port < 4311 ||
        bootstrap.port > 4317
      )
        throw Error("workspace_selection_failed");
      if (signal.aborted || generation !== this.connectGeneration)
        throw Error("connection_superseded");
      this.reconnectTarget = {
        workspace: path,
        instanceId: bootstrap.instanceId,
      };
      return this.openWebSocket(generation, signal, bootstrap);
    }
    if (target) {
      let instanceId: unknown;
      try {
        instanceId = await invoke<unknown>("reconnect_runner", {
          instanceId: target.instanceId,
        });
      } catch (error) {
        throw new Error(
          error === "workspace_invalid" ||
            error === "runner_shutdown_incomplete"
            ? error
            : "runner_not_ready",
          { cause: error },
        );
      }
      if (signal.aborted || generation !== this.connectGeneration)
        throw new Error("connection_superseded");
      if (
        typeof instanceId !== "string" ||
        !/^(?:dev-[A-Za-z0-9-]{1,96}|app-[a-f0-9]{32})$/.test(instanceId)
      )
        throw new Error("unsupported_protocol_version");
      // A replacement can outlive a failed WebSocket handshake. A subsequent
      // click must address that replacement rather than the departed process.
      this.reconnectTarget = { workspace: target.workspace, instanceId };
    }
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
    if (
      (this.selectedProject &&
        (this.expectUnassociated !== (bootstrap.scope === "unassociated") ||
          bootstrap.scope === "corax" ||
          !sameProject(this.selectedProject, bootstrap.workspace))) ||
      (this.reconnectTarget &&
        (this.reconnectTarget.instanceId !== bootstrap.instanceId ||
          !sameProject(this.reconnectTarget.workspace, bootstrap.workspace)))
    )
      throw new Error("workspace_selection_failed");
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
        if (bootstrap.scope === "unassociated") {
          this.expectUnassociated = true;
          this.selectedProject = bootstrap.workspace;
        }
        this.bootstrap = {
          workspace: bootstrap.workspace,
          codexVersion: bootstrap.codexVersion,
          instanceId: bootstrap.instanceId,
          scope: bootstrap.scope,
        };
        this.reconnectTarget =
          bootstrap.scope === "corax"
            ? undefined
            : {
                workspace: bootstrap.workspace,
                instanceId: bootstrap.instanceId,
              };
        this.clearSelection();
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
          this.clearSelection();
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
    this.clearSelection();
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
    const localClose =
      command.type === "session.close" && command.historySource === "corax";
    if (
      localClose &&
      (this.stream?.sessionId !== command.sessionId ||
        this.stream.threadId !== command.threadId)
    )
      throw new Error("session_scope_mismatch");
    const requestId = crypto.randomUUID();
    const result = new Promise<Result>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error("Runner command timed out"));
      }, 30_000);
      const sessionId = "sessionId" in command ? command.sessionId : undefined;
      const target = {
        type: command.type,
        sessionId,
        localClose,
        ...(command.type === "agent.auth"
          ? { authAction: command.action }
          : {}),
        ...(command.type === "channel.manage"
          ? { channelAction: command.action }
          : {}),
        ...(command.type === "provider.manage"
          ? { providerAction: command.action }
          : {}),
        threadId:
          command.type === "session.transcript" ||
          command.type === "runtime.control"
            ? command.threadId
            : sessionId && this.stream?.sessionId === sessionId
              ? this.stream.threadId
              : undefined,
      };
      this.pending.set(requestId, { resolve, reject, timer, target });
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
    if (command.type !== "session.create") return result;
    const connection = this.socket;
    const created = await result;
    if (created.ok) {
      if (connection !== this.socket || !created.sessionId || !created.threadId)
        throw new Error("event_replay_incomplete");
      // session.started is broadcast before the create response. Bind only to
      // the acknowledged session, never to whichever broadcast arrived first.
      try {
        await this.restoreSession(
          created.sessionId,
          created.threadId,
          0,
          false,
        );
      } catch (error) {
        if (connection === this.socket) this.incomplete();
        throw error;
      }
    }
    return created;
  }

  private handleMessage(raw: unknown): void {
    if (typeof raw !== "string") return this.invalidFrame();
    let message: unknown;
    try {
      message = JSON.parse(raw) as unknown;
    } catch {
      return this.invalidFrame();
    }
    if (!message || typeof message !== "object" || Array.isArray(message))
      return this.invalidFrame();
    const envelope = message as Record<string, unknown>;
    if (envelope.kind === "event") {
      if (
        !isCoraxEvent(envelope.event) ||
        (envelope.version !== undefined &&
          envelope.version !== envelope.event.version)
      )
        return this.invalidFrame();
      const event = envelope.event;
      if (event.sessionId === this.stream?.sessionId)
        this.stream.receive(event);
      else if (event.type === "runner.exited")
        this.eventListener?.(event, false, false);
      return;
    }
    if (isCoraxCommandResultEnvelope(envelope)) {
      const pending = this.pending.get(envelope.requestId);
      if (!pending) return;
      if (!matchesResultTarget(pending.target, envelope))
        return this.invalidFrame();
      window.clearTimeout(pending.timer);
      this.pending.delete(envelope.requestId);
      pending.resolve(envelope);
    } else this.invalidFrame();
  }

  private invalidFrame(): void {
    // A bad acknowledgement cannot tell us whether the operation ran.
    // Invalidate guards before settling callers, just as for a lost socket.
    this.disconnect();
    this.stateListener?.("error", "unsupported_protocol_version");
  }

  clearSelection(): void {
    this.stream?.dispose();
    this.stream = undefined;
    this.setReplaying(false);
  }

  private incomplete(): void {
    this.disconnect();
    this.stateListener?.("error", "event_replay_incomplete");
  }

  async restoreSession(
    sessionId: string,
    threadId: string,
    lastSeq = 0,
    historical = true,
  ): Promise<void> {
    this.clearSelection();
    const stream = new SessionStream(
      sessionId,
      threadId,
      lastSeq,
      (sessionId, lastSeq) =>
        this.command({
          type: "session.replay",
          sessionId,
          lastSeq,
          historySource: "corax",
        }),
      (event, history, direct) => this.eventListener?.(event, history, direct),
      () => this.incomplete(),
      (reading) => {
        if (this.stream === stream) this.setReplaying(reading);
      },
    );
    this.stream = stream;
    try {
      await stream.restore(historical);
    } catch (error) {
      // A malformed or incomplete initial replay is different from an
      // ordinary command failure. The persisted history cannot establish a
      // trustworthy stream, so invalidate this connection before exposing the
      // error to the caller and let the application map the stable code.
      if (
        error instanceof Error &&
        error.message === "event_replay_incomplete" &&
        this.stream === stream
      )
        this.incomplete();
      throw error;
    }
  }
}
