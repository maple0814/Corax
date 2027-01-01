import { acpPermission as geminiPermission } from "../acp/permission.js";
export { geminiPermission };
import {
  execFileSync,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  readFileSync,
  realpathSync,
  lstatSync,
  mkdtempSync,
  statSync,
} from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  record,
  supportedChatPermissions,
  type AgentProfile,
  type ApprovalDecision,
  type ChatPermissionMode,
} from "@corax/protocol";
import {
  captureGroup,
  resolveExecutable,
  stopProcessTree,
} from "../codex/process-tree.js";
import { safeEnvironment } from "../codex/environment.js";
import { ProviderFailure } from "../providers/compatible.js";
import { redactSensitiveText } from "../security/redaction.js";
import type { ActivityInput } from "../domain/activity/turn-activity.js";
import { AcpClient } from "../acp/client.js";

// On Windows a version-manager shim can exit before the ACP process does.
// Launch its installed JS entry directly so the monitored PID owns stdio.
function geminiLaunch(env: NodeJS.ProcessEnv) {
  const wrapper = resolveExecutable("gemini", env, process.cwd());
  if (process.platform !== "win32") return { executable: wrapper, args: [] };
  const manager = dirname(dirname(wrapper));
  const roots = [dirname(process.execPath)];
  if (manager.toLowerCase().endsWith("\\.nvmd")) {
    const version = readFileSync(join(manager, "default"), "utf8").trim();
    if (/^\d+\.\d+\.\d+$/.test(version))
      roots.unshift(join(manager, "versions", version));
  }
  for (const root of roots) {
    const entry = join(
      root,
      "node_modules",
      "@google",
      "gemini-cli",
      "bundle",
      "gemini.js",
    );
    if (
      !lstatSync(entry, { throwIfNoEntry: false })?.isFile() ||
      realpathSync(entry) !== entry
    )
      continue;
    const executable = resolveExecutable(join(root, "node.exe"), env, root);
    return { executable, args: [entry] };
  }
  return { executable: wrapper, args: [] };
}
export function geminiRuntime() {
  if (process.platform !== "darwin" && process.platform !== "win32") return;
  try {
    const env = safeEnvironment("desktop");
    const { executable, args } = geminiLaunch(env);
    const file = statSync(executable);
    const version = execFileSync(executable, [...args, "--version"], {
      cwd: tmpdir(),
      env,
      encoding: "utf8",
      timeout: 8000,
      windowsHide: true,
      maxBuffer: 4096,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (version !== (process.platform === "win32" ? "0.73.0" : "0.69.0"))
      return;
    const instanceId =
      "gemini:" +
      createHash("sha256")
        .update(
          JSON.stringify([
            executable,
            ...args.map((path) => {
              const entry = statSync(path);
              return [path, entry.dev, entry.ino, entry.mtimeMs, entry.size];
            }),
            file.dev,
            file.ino,
            file.mtimeMs,
            version,
          ]),
        )
        .digest("hex")
        .slice(0, 32);
    const profile: AgentProfile = {
      version: 1,
      instanceId,
      runtime: "gemini",
      runtimeVersion: version,
      capabilities: [
        "chatPermissions",
        "approvals",
        "readOnly",
        "interrupt",
        "plan",
        "tools",
        "stream",
        ...(process.platform === "win32" &&
        process.env.GEMINI_RESTRICTED_MODE !== "true" &&
        process.env.GEMINI_CLI_TRUST_WORKSPACE !== "false"
          ? ["workspaceWrite" as const]
          : []),
      ],
    };
    return { profile, executable, args };
  } catch {
    return;
  }
}

export type GeminiTurn = {
  live?: import("../providers/live-sessions.js").SessionTurn;
  assets?: import("../server/runner-assets.js").RunnerAssetRegistry;
  workspace: string;
  instanceId: string;
  model: string;
  key: string;
  gateway?: string;
  textOnly?: boolean;
  onDelta?: (text: string) => void;
  signal: AbortSignal;
  check: () => void;
  mode: ChatPermissionMode;
  plan: boolean;
  ask: (
    tool: string,
    summary: string,
    callback: (decision: ApprovalDecision) => void,
  ) => void;
  activity: (input: ActivityInput) => void;
};
const invalid = () => new ProviderFailure("capability_unavailable");
function approvalMode(mode: ChatPermissionMode, plan: boolean) {
  if (plan) return "plan";
  if (mode === "auto-accept-edits") return "auto_edit";
  if (mode === "full-access") return "yolo";
  return "default";
}
function textChunk(value: Record<string, unknown>) {
  if (
    value.sessionId === undefined ||
    !record(value.update) ||
    value.update.sessionUpdate !== "agent_message_chunk" ||
    !record(value.update.content) ||
    value.update.content.type !== "text" ||
    typeof value.update.content.text !== "string"
  )
    return;
  return value.update.content.text;
}
function toolActivity(
  value: Record<string, unknown>,
): ActivityInput | undefined {
  if (
    !record(value.update) ||
    (value.update.sessionUpdate !== "tool_call_update" &&
      value.update.sessionUpdate !== "tool_call")
  )
    return;
  const call = record(value.update.toolCall)
    ? value.update.toolCall
    : value.update;
  if (
    typeof call.toolCallId !== "string" ||
    !call.toolCallId ||
    call.toolCallId.length > 128 ||
    (call.status !== "pending" &&
      call.status !== "in_progress" &&
      call.status !== "completed" &&
      call.status !== "failed" &&
      call.status !== "cancelled")
  )
    return;
  const status =
    call.status === "pending" || call.status === "in_progress"
      ? "running"
      : call.status === "completed"
        ? "completed"
        : call.status === "failed"
          ? "failed"
          : "declined";
  if (call.kind !== "execute") return;
  const raw = record(call.rawInput) ? call.rawInput : undefined;
  const command =
    (raw && typeof raw.command === "string" ? raw.command : undefined) ??
    (typeof call.title === "string" ? call.title : undefined);
  if (!command || !command.trim() || command.length > 2048) return;
  const safe = redactSensitiveText(command, 2048);
  if (safe.includes("\0") || /\p{Cf}/u.test(safe)) return;
  return {
    itemId: `gemini:${call.toolCallId}`,
    tool: {
      kind: "command" as const,
      status,
      command: safe,
      exitCode: null,
      truncated: safe !== command,
    },
  };
}

export async function runGemini(turn: GeminiTurn, prompt: string) {
  const driver = await openGemini(turn);
  try {
    return await driver.send(turn, prompt);
  } finally {
    await driver.close();
  }
}

export async function openGemini(initial: GeminiTurn) {
  const runtime = geminiRuntime();
  if (
    !runtime ||
    (!initial.textOnly &&
      !supportedChatPermissions(runtime.profile).includes(initial.mode)) ||
    runtime.profile.instanceId !== initial.instanceId ||
    !/^gemini-[a-zA-Z0-9._-]{1,128}$/.test(initial.model) ||
    initial.key.length < 6
  )
    throw invalid();
  initial.check();
  const assets = initial.assets;
  const signal = AbortSignal.any([initial.signal, AbortSignal.timeout(600000)]);
  const parent = assets?.instance.manifest.instanceDir ?? tmpdir();
  let home: string | undefined;
  let inode: number | undefined;
  let receipt:
    | ReturnType<
        NonNullable<NonNullable<GeminiTurn["assets"]>["planGeminiAsset"]>
      >
    | undefined;
  const processAsset = assets?.planGeminiAsset?.("process", runtime.executable);
  const directoryAsset = assets?.planGeminiAsset?.(
    "directory",
    join(parent, "corax-gemini-"),
  );
  const env = safeEnvironment("desktop");
  let child: ChildProcess | undefined;
  let identity:
    | {
        pid: number;
        processGroupId: number | null;
        startedAt: string;
        executable: string;
        parentPid: number;
        cwd: string;
        version: string;
      }
    | undefined;
  let group: ReturnType<typeof captureGroup> = [];
  let client: AcpClient | undefined;
  let stopping: Promise<void> | undefined;
  let active:
    | {
        update: (value: Record<string, unknown>) => void;
        ask: import("../acp/client.js").PermissionRequest;
      }
    | undefined;
  const {
    mode: expected,
    instanceId,
    workspace,
    model,
    plan,
    textOnly,
  } = initial;
  async function dispose() {
    let failure: unknown;
    try {
      await client?.close();
      if (process.platform === "win32" && child) {
        // A Windows CLI shim must let its stdio child release the working directory.
        for (
          let i = 0;
          i < 40 && child.exitCode === null && child.signalCode === null;
          i++
        )
          await delay(100);
      }
      const cleaned =
        child?.stdin && identity
          ? await stopProcessTree(
              child as ChildProcessWithoutNullStreams,
              identity,
              group,
            )
          : true;
      if (identity) processAsset?.(cleaned ? "removed" : "failed", identity);
      else processAsset?.("removed");
      if (!cleaned) failure = invalid();
      else if (
        home &&
        inode !== undefined &&
        lstatSync(home).ino === inode &&
        lstatSync(home).isDirectory()
      ) {
        await rm(home, { recursive: true, maxRetries: 10, retryDelay: 200 });
        receipt?.("removed");
      } else if (home) receipt?.("failed");
      else receipt?.("removed");
    } catch {
      failure = invalid();
    }
    if (failure) throw failure;
  }
  const close = () => (stopping ??= dispose());
  try {
    signal.throwIfAborted();
    receipt = directoryAsset;
    home = mkdtempSync(join(parent, "corax-gemini-"));
    inode = lstatSync(home).ino;
    receipt?.("created", { home, inode });
    const isolatedToolSource = `corax-disabled-${randomUUID()}`;
    const mode = approvalMode(
      initial.textOnly ? "approval-required" : initial.mode,
      initial.plan,
    );
    const modeId = mode === "auto_edit" ? "autoEdit" : mode;
    const args = [
      ...runtime.args,
      "--acp",
      "--model",
      initial.model,
      "--approval-mode",
      mode,
      // ACP receives no project or user MCP/extension configuration.
      "--extensions",
      isolatedToolSource,
      "--allowed-mcp-server-names",
      isolatedToolSource,
    ];

    client = await AcpClient.start(runtime.executable, args, {
      version: runtime.profile.runtimeVersion,
      modeId,
      cwd: initial.textOnly ? home : initial.workspace,
      env: {
        PATH: env.PATH,
        SystemRoot: env.SystemRoot,
        USERPROFILE: home,
        TEMP: home,
        TMP: home,
        GOOGLE_GEMINI_BASE_URL: initial.gateway,
        GEMINI_CLI_NO_RELAUNCH: "1",
        HOME: home,
        GEMINI_CLI_HOME: home,
        GEMINI_CLI_TRUST_WORKSPACE:
          modeId === "autoEdit" || modeId === "yolo" ? "true" : "false",
        TMPDIR: home,
        XDG_CONFIG_HOME: join(home, "config"),
        XDG_DATA_HOME: join(home, "data"),
        XDG_CACHE_HOME: join(home, "cache"),
        GEMINI_API_KEY: initial.key,
        NO_PROXY: "127.0.0.1",
      },
      onSpawn: (started) => {
        child = started;
        if (!started.pid) throw invalid();
        identity = {
          pid: started.pid,
          processGroupId: process.platform === "win32" ? null : started.pid,
          startedAt: new Date().toISOString(),
          executable: runtime.executable,
          parentPid: process.pid,
          cwd: initial.textOnly ? home! : initial.workspace,
          version: runtime.profile.runtimeVersion,
        };
        group = captureGroup(identity);
        processAsset?.("created", identity);
      },
      signal,
      onUpdate(value) {
        active?.update(value);
      },
      permission: async (params) =>
        active ? active.ask(params) : { outcome: "cancelled" },
    });
    const connection = client;
    async function send(turn: GeminiTurn, prompt: string) {
      if (
        active ||
        turn.mode !== expected ||
        turn.model !== model ||
        turn.instanceId !== instanceId ||
        turn.workspace !== workspace ||
        turn.plan !== plan ||
        turn.textOnly !== textOnly
      )
        throw invalid();
      const signal = AbortSignal.any([
        turn.signal,
        AbortSignal.timeout(600000),
      ]);
      signal.throwIfAborted();
      let text = "";
      let stopReason: string | undefined;
      active = {
        update: (value) => {
          turn.check();
          const activity = toolActivity(value);
          if (activity) turn.activity(activity);
          const delta = textChunk(value);
          if (delta) {
            if (text.length + delta.length > 65536) throw invalid();
            text += delta;
            turn.onDelta?.(delta);
          }
          if (
            record(value.update) &&
            value.update.sessionUpdate === "current_mode_update" &&
            value.update.currentModeId !== modeId
          )
            throw invalid();
          if (
            record(value.update) &&
            value.update.sessionUpdate === "state_update" &&
            value.update.state === "idle" &&
            typeof value.update.stopReason === "string"
          )
            stopReason = value.update.stopReason;
        },
        ask: async (params) => {
          turn.check();
          if (turn.textOnly || turn.plan) return { outcome: "cancelled" };
          const { allow, deny, summary } = geminiPermission(params, turn.key);
          if (!allow) return { outcome: "cancelled" };
          return new Promise((resolve) =>
            turn.ask("Gemini CLI", summary, (decision) => {
              turn.check();
              signal.throwIfAborted();
              const optionId = decision === "accept" ? allow : deny;
              resolve(
                optionId
                  ? { outcome: "selected", optionId }
                  : { outcome: "cancelled" },
              );
            }),
          );
        },
      };
      const abort = () => connection.cancel();
      signal.addEventListener("abort", abort, { once: true });
      try {
        turn.check();
        const result = await connection.prompt(prompt, 600000);
        signal.throwIfAborted();
        turn.check();
        const terminal =
          typeof result.stopReason === "string"
            ? result.stopReason
            : stopReason;
        if (terminal !== "end_turn" || !text.trim() || text.includes(turn.key))
          throw new ProviderFailure("provider_response");
        return {
          text: redactSensitiveText(text, 65536),
          responses: [{ model, usage: null }],
        };
      } finally {
        active = undefined;
        signal.removeEventListener("abort", abort);
      }
    }
    return { send, close, alive: () => !stopping && connection.alive };
  } catch (error) {
    await close();
    throw error;
  }
}
