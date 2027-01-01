import { randomUUID } from "node:crypto";
import {
  execFileSync,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import { mkdtempSync, lstatSync, rmSync } from "node:fs";
import { join } from "node:path";
import { grokExecutable, grokVersion } from "../grok/runtime.js";
import type { AcpDiscovery } from "@corax/protocol";
import type { RunnerAssetRegistry } from "../server/runner-assets.js";
import { safeEnvironment } from "../codex/environment.js";
import {
  captureGroup,
  stopProcessTree,
  resolveExecutable,
  type AppServerIdentity,
} from "../codex/process-tree.js";
import { ProviderFailure } from "../providers/compatible.js";
import { AcpClient } from "./client.js";

const closed = "http://127.0.0.1:1";
const definitions = {
  antigravity: { command: "agy", version: "1.6.7", args: ["acp"] },
  "grok-build": {
    command: "grok",
    version: grokVersion,
    args: [
      "agent",
      "--no-leader",
      "--cli-chat-proxy-base-url",
      closed,
      "--xai-api-base-url",
      closed,
      "stdio",
    ],
  },
};
// Probe an empty account and directory. Discovery never sends a prompt or uses user credentials.
export async function inspectAcp(
  runtime: AcpDiscovery["runtime"],
  assets: Pick<RunnerAssetRegistry, "instance" | "planClaudeAsset">,
  signal: AbortSignal,
): Promise<AcpDiscovery> {
  const { version, command, args } = definitions[runtime];
  const env = safeEnvironment("desktop");
  let executable: string;
  try {
    const root = assets.instance.manifest.instanceDir;
    executable =
      runtime === "grok-build"
        ? grokExecutable(root)
        : resolveExecutable(command, env, root);
  } catch {
    return { runtime, status: "missing" };
  }
  const prefix = join(assets.instance.manifest.instanceDir, "corax-acp-");
  const directory = assets.planClaudeAsset("directory", prefix, runtime);
  const cwd = mkdtempSync(prefix);
  const original = lstatSync(cwd);
  const trySession = process.platform === "win32";
  const marker = randomUUID();
  const isolated = {
    ...(trySession && runtime === "grok-build" ? { XAI_API_KEY: marker } : {}),
    ...(trySession && runtime === "antigravity"
      ? {
          GEMINI_API_KEY: marker,
          GOOGLE_API_KEY: marker,
          GOOGLE_GEMINI_BASE_URL: closed,
        }
      : {}),
    PATH:
      process.platform === "win32"
        ? join(env.SystemRoot ?? "C:\\Windows", "System32")
        : "/usr/bin:/bin",
    SystemRoot: env.SystemRoot,
    HOME: cwd,
    USERPROFILE: cwd,
    TMPDIR: cwd,
    TEMP: cwd,
    TMP: cwd,
    APPDATA: cwd,
    LOCALAPPDATA: cwd,
    XDG_CONFIG_HOME: cwd,
    GROK_HOME: join(cwd, ".grok"),
    HTTP_PROXY: closed,
    HTTPS_PROXY: closed,
    ALL_PROXY: closed,
    NO_COLOR: "1",
    DO_NOT_TRACK: "1",
  };
  let identity: AppServerIdentity | undefined;
  let child: ChildProcessWithoutNullStreams | undefined;
  let group: ReturnType<typeof captureGroup> = [];
  let agent: typeof directory | undefined;
  async function inspect(): Promise<AcpDiscovery> {
    let initialized = false;
    try {
      directory("created", { path: cwd, inode: original.ino });
      signal.throwIfAborted();
      if (runtime === "grok-build") {
        const probe = assets.planClaudeAsset("process", executable, runtime);
        try {
          const output = execFileSync(executable, ["--version"], {
            cwd,
            env: isolated,
            timeout: 3000,
            maxBuffer: 4096,
            encoding: "utf8",
            windowsHide: true,
            stdio: ["ignore", "pipe", "ignore"],
          });
          if (output.trim() !== "grok 1.0.112 (87734434fd21)")
            return { runtime, status: "unverified" };
        } finally {
          probe("removed");
        }
      }
      agent = assets.planClaudeAsset("process", executable, runtime);
      const connection = await AcpClient.start(executable, args, {
        cwd,
        env: isolated,
        signal,
        version,
        runtime,
        initializeOnly: !trySession,
        onInitialized: () => {
          initialized = true;
        },
        onUpdate: () => {},
        permission: async () => ({ outcome: "cancelled" }),
        onSpawn(started) {
          child = started as ChildProcessWithoutNullStreams;
          identity = {
            pid: started.pid!,
            parentPid: process.pid,
            processGroupId: process.platform === "win32" ? null : started.pid!,
            startedAt: new Date().toISOString(),
            executable,
            cwd,
            version,
          };
          group = captureGroup(identity);
          agent?.("created", { ...identity });
        },
      });
      await connection.close();
      if (connection.sessionModels)
        return {
          runtime,
          status: "session",
          version,
          modelCount: connection.sessionModels.count,
        };
      return { runtime, status: "initialized", version };
    } catch {
      if (initialized) return { runtime, status: "initialized", version };
      return { runtime, status: "unverified" };
    }
  }
  const result = await inspect();
  const clean =
    !child || (identity && (await stopProcessTree(child, identity, group)));
  agent?.(clean ? "removed" : "failed");
  const current = lstatSync(cwd, { throwIfNoEntry: false });
  if (
    !clean ||
    !current?.isDirectory() ||
    current.dev !== original.dev ||
    current.ino !== original.ino
  ) {
    directory("failed");
    throw new ProviderFailure("provider_cleanup");
  }
  try {
    rmSync(cwd, { recursive: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    directory("failed");
    throw new ProviderFailure("provider_cleanup");
  }
  directory("removed");
  return result;
}
