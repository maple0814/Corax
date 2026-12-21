import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { createDevInstance, registerAsset, updateAsset, type DevInstance } from "../apps/runner/src/isolation/manifest.js";
import { cleanupDevInstance } from "../apps/runner/src/isolation/cleanup.js";
import { CORAX_VERSION, parseRunnerConfig } from "../apps/runner/src/config/index.js";

type JsonRpcMessage = {
  jsonrpc?: "2.0";
  id?: string | number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
};

type Pending = {
  resolve: (message: JsonRpcMessage) => void;
  reject: (error: Error) => void;
};

type NotificationWaiter = {
  method: string;
  resolve: (message: JsonRpcMessage) => void;
  reject: (error: Error) => void;
};

function safeEnvironment(): NodeJS.ProcessEnv {
  const allowed = [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "TMP",
    "TEMP",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TERM",
    "TERM_PROGRAM",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "XDG_CACHE_HOME",
    "CODEX_HOME",
  ];
  const environment: NodeJS.ProcessEnv = {};
  for (const key of allowed) {
    const value = process.env[key];
    if (value !== undefined) environment[key] = value;
  }
  environment.CORAX_MODE = "dev-isolated";
  return environment;
}

function send(child: ChildProcessWithoutNullStreams, message: JsonRpcMessage): void {
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
}

function waitForResponse(pending: Map<string | number, Pending>, id: string | number): Promise<JsonRpcMessage> {
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

function waitForNotification(waiters: NotificationWaiter[], method: string, timeoutMs: number): Promise<JsonRpcMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const index = waiters.findIndex((waiter) => waiter.resolve === resolve);
      if (index >= 0) waiters.splice(index, 1);
      reject(new Error(`timed out waiting for ${method}`));
    }, timeoutMs);
    waiters.push({
      method,
      resolve: (message) => {
        clearTimeout(timer);
        resolve(message);
      },
      reject,
    });
  });
}

async function terminate(child: ChildProcessWithoutNullStreams): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return true;
  if (process.platform !== "win32" && child.pid) {
    try {
      process.kill(-child.pid, "SIGTERM");
    } catch {
      child.kill("SIGTERM");
    }
  } else {
    child.kill("SIGTERM");
  }

  await new Promise((resolve) => setTimeout(resolve, 750));
  if (child.exitCode === null && child.signalCode === null) {
    if (process.platform !== "win32" && child.pid) {
      try {
        process.kill(-child.pid, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    } else {
      child.kill("SIGKILL");
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return child.exitCode !== null || child.signalCode !== null;
}

function summarizeMessage(message: JsonRpcMessage): Record<string, unknown> {
  return {
    id: message.id ?? null,
    method: message.method ?? null,
    resultKeys: message.result ? Object.keys(message.result) : [],
    error: message.error?.message ?? null,
  };
}

async function main(): Promise<void> {
  const config = parseRunnerConfig();
  let instance: DevInstance | undefined;
  let child: ChildProcessWithoutNullStreams | undefined;
  const notifications: Record<string, unknown>[] = [];

  try {
    instance = createDevInstance({
      projectRoot: config.projectRoot,
      workspace: config.workspace,
      coraxVersion: CORAX_VERSION,
      instanceId: config.instanceId,
    });

    const processAssetId = `${instance.manifest.instanceId}:codex-app-server`;
    instance = registerAsset(instance, {
      assetId: processAssetId,
      assetType: "process",
      scope: "app",
      locator: "command:codex app-server --listen stdio://",
      createdBy: `corax/${CORAX_VERSION}`,
      createdAt: new Date().toISOString(),
      owner: "corax_owned",
      creationIntentId: `${instance.manifest.instanceId}:codex-app-server`,
      expectedIdentity: { parentPid: process.pid, executable: "codex", status: "planned" },
      dependencies: [`${instance.manifest.instanceId}:instance-dir`],
      cleanupPolicy: "terminate_verified_process_tree",
      userData: false,
      secretBearing: false,
      status: "planned",
    });

    child = spawn("codex", ["app-server", "--listen", "stdio://"], {
      cwd: config.workspace,
      env: safeEnvironment(),
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
      shell: false,
    });

    if (!child.pid) throw new Error("codex app-server did not provide a pid");
    instance = updateAsset(instance, processAssetId, {
      locator: `pid:${child.pid}`,
      expectedIdentity: { pid: child.pid, executable: "codex", parentPid: process.pid },
      status: "created",
    });

    const pending = new Map<string | number, Pending>();
    const notificationWaiters: NotificationWaiter[] = [];
    const stdout = createInterface({ input: child.stdout });
    stdout.on("line", (line) => {
      try {
        const message = JSON.parse(line) as JsonRpcMessage;
        if (message.id !== undefined && pending.has(message.id)) {
          pending.get(message.id)?.resolve(message);
          pending.delete(message.id);
        } else if (message.method) {
          notifications.push({ method: message.method, params: message.params ?? {} });
          const matching = notificationWaiters.findIndex((waiter) => waiter.method === message.method);
          if (matching >= 0) {
            const waiter = notificationWaiters.splice(matching, 1)[0];
            waiter.resolve(message);
          }
        }
      } catch {
        notifications.push({ method: "corax.protocol.invalid_json" });
      }
    });

    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8").replaceAll(/(Bearer\s+)[^\s]+/gi, "$1[REDACTED]");
    });

    const initializePromise = waitForResponse(pending, 1);
    send(child, { id: 1, method: "initialize", params: { clientInfo: { name: "corax-smoke", version: CORAX_VERSION } } });
    const initialize = await initializePromise;
    if (initialize.error) throw new Error(`initialize failed: ${initialize.error.message ?? "unknown error"}`);
    send(child, { method: "initialized", params: {} });

    const threadStartPromise = waitForResponse(pending, 2);
    send(child, {
      id: 2,
      method: "thread/start",
      params: { cwd: config.workspace, ephemeral: true },
    });
    const threadStart = await threadStartPromise;
    const thread = threadStart.result?.thread as { id?: string } | undefined;
    if (!thread?.id) throw new Error("thread/start did not return a thread id");

    const turnStartPromise = waitForResponse(pending, 3);
    const completionPromise = waitForNotification(notificationWaiters, "turn/completed", 30000);
    send(child, {
      id: 3,
      method: "turn/start",
      params: {
        threadId: thread.id,
        input: [{ type: "text", text: "Reply with exactly CORAX_SMOKE_OK. Do not use tools." }],
      },
    });
    const turnStart = await turnStartPromise;
    if (turnStart.error) throw new Error(`turn/start failed: ${turnStart.error.message ?? "unknown error"}`);
    await completionPromise;
    const result = {
      status: "ok",
      codex: "app-server",
      transport: "stdio",
      workspace: config.workspace,
      threadId: thread.id,
      notifications: notifications.map((notification) => notification.method),
      stderr: stderr ? "present_redacted" : "empty",
    };
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    const stopped = child ? await terminate(child) : true;
    if (instance && stopped) {
      const cleanup = cleanupDevInstance(instance);
      if (!cleanup.removed) {
        process.stderr.write(`Corax smoke cleanup retained: ${cleanup.retained.join(", ")}\n`);
        process.exitCode = 2;
      }
    } else if (instance) {
      process.stderr.write(`Corax smoke cleanup blocked: app-server process did not stop\n`);
      process.exitCode = 2;
    }
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "unknown error";
  process.stderr.write(`Corax Codex smoke failed: ${message}\n`);
  process.exitCode = 1;
});
