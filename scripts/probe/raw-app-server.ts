import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import { resolve } from "node:path";
import {
  captureGroup,
  resolveExecutable,
  stopProcessTree,
  type AppServerIdentity,
  type Member,
} from "../../apps/runner/src/codex/process-tree.js";
import { safeEnvironment } from "../../apps/runner/src/codex/environment.js";

export type JsonRpcObject = Record<string, unknown> & {
  id?: number | string;
  method?: string;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
  params?: Record<string, unknown>;
};

type PendingRequest = {
  resolve: (frame: JsonRpcObject) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

const maxFrameBytes = 4 * 1024 * 1024;
const maxRememberedFrames = 128;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class RawAppServer extends EventEmitter {
  private readonly pending = new Map<number, PendingRequest>();
  private readonly recentFrames: JsonRpcObject[] = [];
  private buffer = "";
  private droppingOversizeFrame = false;
  private nextId = 1;
  private spawned?: AppServerIdentity;
  private members: Member[] = [];

  private constructor(readonly child: ChildProcessWithoutNullStreams) {
    super();
    child.stdout.setEncoding("utf8");
    child.stderr.resume();
    child.stdout.on("data", (chunk: string) => this.onData(chunk));
    child.stdout.on("error", () => this.failPending("codex_stdout_error"));
    child.stdin.on("error", () => this.failPending("codex_stdin_error"));
    child.on("error", () => this.failPending("codex_process_error"));
    child.on("exit", () => this.failPending("codex_process_exited"));
  }

  get identity(): AppServerIdentity | undefined {
    return this.spawned;
  }

  static async start(cwd: string): Promise<RawAppServer> {
    const env = safeEnvironment();
    const root = resolve(cwd);
    const executable = resolveExecutable("codex", env, root);
    const child = spawn(executable, ["app-server", "--listen", "stdio://"], {
      cwd: root,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
      shell: false,
    });
    const server = new RawAppServer(child);
    if (!child.pid) {
      await new Promise<void>((resolveSpawn, rejectSpawn) => {
        child.once("spawn", resolveSpawn);
        child.once("error", () => rejectSpawn(new Error("codex_spawn_failed")));
      });
    }
    if (!child.pid) throw new Error("codex_spawn_failed");
    server.spawned = Object.freeze({
      pid: child.pid,
      processGroupId: process.platform === "win32" ? null : child.pid,
      startedAt: new Date().toISOString(),
      executable,
      parentPid: process.pid,
      cwd: root,
      version: "unknown",
    });
    return server;
  }

  async initialize(clientVersion: string): Promise<string> {
    const response = await this.request("initialize", {
      clientInfo: { name: "corax-approval-probe", version: clientVersion },
    });
    const userAgent = response.result?.userAgent;
    if (typeof userAgent !== "string") throw new Error("initialize_invalid");
    const version = /(?:^|\/)(\d+\.\d+\.\d+)(?:\s|$)/.exec(userAgent)?.[1];
    if (!version) throw new Error("codex_version_missing");
    this.spawned = Object.freeze({ ...this.spawned!, version });
    this.members = captureGroup(this.spawned);
    this.write({ jsonrpc: "2.0", method: "initialized", params: {} });
    return version;
  }

  request(
    method: string,
    params: Record<string, unknown>,
    timeoutMs = 30_000,
  ): Promise<JsonRpcObject> {
    const id = this.nextId++;
    return new Promise((resolveRequest, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("codex_request_timeout"));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolveRequest, reject, timer });
      try {
        this.write({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(
          error instanceof Error ? error : new Error("codex_write_failed"),
        );
      }
    });
  }

  waitFor(
    predicate: (frame: JsonRpcObject) => boolean,
    timeoutMs: number,
  ): Promise<JsonRpcObject> {
    const known = this.recentFrames.find(predicate);
    if (known) return Promise.resolve(known);
    return new Promise((resolveFrame, reject) => {
      const timer = setTimeout(() => {
        this.off("frame", onFrame);
        reject(new Error("codex_observation_timeout"));
      }, timeoutMs);
      const onFrame = (frame: JsonRpcObject): void => {
        if (!predicate(frame)) return;
        clearTimeout(timer);
        this.off("frame", onFrame);
        resolveFrame(frame);
      };
      this.on("frame", onFrame);
    });
  }

  respond(id: number | string, result: Record<string, unknown>): void {
    this.write({ jsonrpc: "2.0", id, result });
  }

  stop(): Promise<boolean> {
    if (!this.spawned) return Promise.resolve(!this.child.pid);
    return stopProcessTree(this.child, this.spawned, this.members);
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    while (true) {
      const newline = this.buffer.indexOf("\n");
      if (newline < 0) {
        if (this.buffer.length > maxFrameBytes) {
          this.buffer = "";
          this.droppingOversizeFrame = true;
          this.failPending("codex_frame_too_large");
        }
        return;
      }
      const line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      if (this.droppingOversizeFrame) {
        this.droppingOversizeFrame = false;
        continue;
      }
      if (line.length > maxFrameBytes) {
        this.failPending("codex_frame_too_large");
        continue;
      }
      this.onLine(line);
    }
  }

  private onLine(line: string): void {
    if (!line) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      this.failPending("codex_invalid_json");
      return;
    }
    if (!isRecord(parsed)) {
      this.failPending("codex_invalid_frame");
      return;
    }
    const frame = parsed as JsonRpcObject;
    if (typeof frame.method === "string") {
      this.remember(frame);
      return;
    }
    if (typeof frame.id !== "number") return;
    const pending = this.pending.get(frame.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(frame.id);
    if (frame.error) pending.reject(new Error("codex_rpc_rejected"));
    else pending.resolve(frame);
    this.remember(frame);
  }

  private remember(frame: JsonRpcObject): void {
    this.recentFrames.push(frame);
    if (this.recentFrames.length > maxRememberedFrames)
      this.recentFrames.shift();
    this.emit("frame", frame);
  }

  private write(message: object): void {
    if (this.child.exitCode !== null || !this.child.stdin.writable)
      throw new Error("codex_process_exited");
    if (
      this.child.stdin.writableNeedDrain ||
      this.child.stdin.writableLength > 128 * 1024
    )
      throw new Error("codex_backpressure");
    this.child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  private failPending(code: string): void {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(code));
    }
    this.pending.clear();
  }
}
