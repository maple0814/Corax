import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import {
  createDevInstance,
  registerAsset,
  updateAsset,
  type DevInstance,
} from "../apps/runner/src/isolation/manifest.js";
import { cleanupDevInstance } from "../apps/runner/src/isolation/cleanup.js";
import {
  CORAX_VERSION,
  parseRunnerConfig,
} from "../apps/runner/src/config/index.js";
import { redactSensitiveText } from "../apps/runner/src/security/redaction.js";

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

function send(
  child: ChildProcessWithoutNullStreams,
  message: JsonRpcMessage,
): void {
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
}

function waitForResponse(
  pending: Map<string | number, Pending>,
  id: string | number,
): Promise<JsonRpcMessage> {
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}

function waitForNotification(
  waiters: NotificationWaiter[],
  method: string,
  timeoutMs: number,
): Promise<JsonRpcMessage> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const index = waiters.indexOf(waiter);
      if (index >= 0) waiters.splice(index, 1);
      reject(new Error(`timed out waiting for ${method}`));
    }, timeoutMs);
    const waiter: NotificationWaiter = {
      method,
      resolve: (message) => {
        clearTimeout(timer);
        resolve(message);
      },
      reject,
    };
    waiters.push(waiter);
  });
}

function extractDelta(message: JsonRpcMessage): string | undefined {
  const params = message.params;
  if (!params) return undefined;
  if (typeof params.delta === "string") return params.delta;
  if (typeof params.text === "string") return params.text;
  const item = params.item;
  if (!item || typeof item !== "object" || Array.isArray(item))
    return undefined;
  const itemRecord = item as Record<string, unknown>;
  if (typeof itemRecord.delta === "string") return itemRecord.delta;
  return typeof itemRecord.text === "string" ? itemRecord.text : undefined;
}

async function terminate(
  child: ChildProcessWithoutNullStreams,
): Promise<boolean> {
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

async function main(): Promise<void> {
  const config = parseRunnerConfig();
  let instance: DevInstance | undefined;
  let child: ChildProcessWithoutNullStreams | undefined;
  let processAssetId: string | undefined;
  const notifications: Record<string, unknown>[] = [];
  let activeAssistantText = "";

  try {
    instance = createDevInstance({
      projectRoot: config.projectRoot,
      workspace: config.workspace,
      coraxVersion: CORAX_VERSION,
      instanceId: config.instanceId,
    });

    const registeredProcessAssetId = `${instance.manifest.instanceId}:codex-app-server`;
    instance = registerAsset(instance, {
      assetId: registeredProcessAssetId,
      assetType: "process",
      scope: "app",
      locator: "command:codex app-server --listen stdio://",
      createdBy: `corax/${CORAX_VERSION}`,
      createdAt: new Date().toISOString(),
      owner: "corax_owned",
      creationIntentId: `${instance.manifest.instanceId}:codex-app-server`,
      expectedIdentity: {
        parentPid: process.pid,
        executable: "codex",
        status: "planned",
      },
      dependencies: [`${instance.manifest.instanceId}:instance-dir`],
      cleanupPolicy: "terminate_verified_process_tree",
      userData: false,
      secretBearing: false,
      status: "planned",
    });
    processAssetId = registeredProcessAssetId;

    child = spawn("codex", ["app-server", "--listen", "stdio://"], {
      cwd: config.workspace,
      env: safeEnvironment(),
      stdio: ["pipe", "pipe", "pipe"],
      detached: process.platform !== "win32",
      shell: false,
    });

    if (!child.pid) throw new Error("codex app-server did not provide a pid");
    instance = updateAsset(instance, registeredProcessAssetId, {
      locator: `pid:${child.pid}`,
      expectedIdentity: {
        pid: child.pid,
        executable: "codex",
        parentPid: process.pid,
      },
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
          notifications.push({ method: message.method });
          if (message.method === "item/agentMessage/delta")
            activeAssistantText += extractDelta(message) ?? "";
          const matching = notificationWaiters.findIndex(
            (waiter) => waiter.method === message.method,
          );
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
      stderr = redactSensitiveText(stderr + chunk.toString("utf8"), 16_000);
    });

    const initializePromise = waitForResponse(pending, 1);
    send(child, {
      id: 1,
      method: "initialize",
      params: { clientInfo: { name: "corax-smoke", version: CORAX_VERSION } },
    });
    const initialize = await initializePromise;
    if (initialize.error)
      throw new Error(
        `initialize failed: ${initialize.error.message ?? "unknown error"}`,
      );
    send(child, { method: "initialized", params: {} });

    const threadStartPromise = waitForResponse(pending, 2);
    send(child, {
      id: 2,
      method: "thread/start",
      params: {
        cwd: config.workspace,
        ephemeral: true,
        approvalPolicy: "on-request",
        sandbox: "read-only",
      },
    });
    const threadStart = await threadStartPromise;
    if (threadStart.error)
      throw new Error(
        redactSensitiveText(
          `thread/start failed: ${threadStart.error.message ?? "unknown error"}`,
          2_000,
        ),
      );
    const thread = threadStart.result?.thread as { id?: string } | undefined;
    if (!thread?.id) throw new Error("thread/start did not return a thread id");

    const runTurn = async (id: number, expectedText: string): Promise<void> => {
      activeAssistantText = "";
      const turnStartPromise = waitForResponse(pending, id);
      const completionPromise = waitForNotification(
        notificationWaiters,
        "turn/completed",
        30_000,
      );
      send(child!, {
        id,
        method: "turn/start",
        params: {
          threadId: thread.id,
          input: [
            {
              type: "text",
              text: `Reply with only this exact text: ${expectedText}. Do not use tools.`,
            },
          ],
        },
      });
      const turnStart = await turnStartPromise;
      if (turnStart.error)
        throw new Error(
          redactSensitiveText(
            `turn/start failed: ${turnStart.error.message ?? "unknown error"}`,
            2_000,
          ),
        );
      const completion = await completionPromise;
      const turnRecord = completion.params?.turn;
      const status =
        turnRecord &&
        typeof turnRecord === "object" &&
        !Array.isArray(turnRecord)
          ? (turnRecord as Record<string, unknown>).status
          : completion.params?.status;
      if (status !== "completed")
        throw new Error(
          `turn did not complete successfully (status: ${typeof status === "string" ? status : "unknown"})`,
        );
      if (!activeAssistantText.includes(expectedText))
        throw new Error("Codex did not return the expected smoke marker");
    };

    await runTurn(3, "CORAX_SMOKE_FIRST_OK");
    await runTurn(4, "CORAX_SMOKE_SECOND_OK");
    const result = {
      status: "ok",
      codex: "app-server",
      transport: "stdio",
      workspace: config.workspace,
      threadId: thread.id,
      notifications: notifications.map((notification) => notification.method),
      turns: 2,
      streamedTextValidated: true,
      stderr: stderr ? "present_redacted" : "empty",
    };
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    const stopped = child ? await terminate(child) : true;
    if (instance && stopped) {
      try {
        if (processAssetId)
          instance = updateAsset(instance, processAssetId, {
            status: "removed",
          });
        const cleanup = cleanupDevInstance(instance);
        if (!cleanup.removed) {
          process.stderr.write(
            `Corax smoke cleanup retained: ${cleanup.retained.join(", ")}\n`,
          );
          process.exitCode = 2;
        }
      } catch (cleanupError) {
        const message = redactSensitiveText(
          cleanupError instanceof Error
            ? cleanupError.message
            : "unknown cleanup error",
          2_000,
        );
        process.stderr.write(`Corax smoke cleanup failed: ${message}\n`);
        process.exitCode = 2;
      }
    } else if (instance) {
      process.stderr.write(
        `Corax smoke cleanup blocked: app-server process did not stop\n`,
      );
      process.exitCode = 2;
    }
  }
}

main().catch((error: unknown) => {
  const message = redactSensitiveText(
    error instanceof Error ? error.message : "unknown error",
    2_000,
  );
  process.stderr.write(`Corax Codex smoke failed: ${message}\n`);
  process.exitCode = 1;
});
