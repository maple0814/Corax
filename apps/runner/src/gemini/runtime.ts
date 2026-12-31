import {
  execFileSync,
  type ChildProcess,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  record,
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
import { AcpClient } from "./acp-client.js";

export function geminiRuntime() {
  if (process.platform !== "darwin") return;
  try {
    const env = safeEnvironment("desktop");
    const executable = resolveExecutable("gemini", env, process.cwd());
    const file = statSync(executable);
    const version = execFileSync(executable, ["--version"], {
      cwd: tmpdir(),
      env,
      encoding: "utf8",
      timeout: 2500,
      maxBuffer: 4096,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (version !== "0.69.0") return;
    const instanceId =
      "gemini:" +
      createHash("sha256")
        .update(
          JSON.stringify([
            executable,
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
        "interrupt",
        "plan",
        "tools",
      ],
    };
    return { profile, executable };
  } catch {
    return;
  }
}

export type GeminiTurn = {
  assets?: import("../server/runner-assets.js").RunnerAssetRegistry;
  workspace: string;
  instanceId: string;
  model: string;
  key: string;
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
function permissionSummary(value: Record<string, unknown>, key: string) {
  const title = typeof value.title === "string" ? value.title : "Agent request";
  const description =
    typeof value.description === "string" ? value.description : "";
  const summary = `${title}\n${description}`.trim();
  if (
    summary.length > 4000 ||
    summary.includes(key) ||
    redactSensitiveText(summary, 4000) !== summary ||
    /\p{Cf}/u.test(summary)
  )
    throw invalid();
  return summary;
}
function selectedAllow(params: Record<string, unknown>, key: string) {
  if (
    typeof params.sessionId !== "string" ||
    !Array.isArray(params.options) ||
    params.options.length < 1 ||
    params.options.length > 32
  )
    throw invalid();
  const options = params.options.filter(
    (item): item is Record<string, unknown> => record(item),
  );
  const allow = options.find(
    (item) =>
      typeof item.optionId === "string" &&
      (item.kind === "allow_once" || item.kind === "allow_always"),
  );
  const deny = options.find(
    (item) =>
      typeof item.optionId === "string" &&
      (item.kind === "reject_once" || item.kind === "reject_always"),
  );
  return { allow, deny, summary: permissionSummary(params, key) };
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
    value.update.sessionUpdate !== "tool_call_update" ||
    !record(value.update.toolCall)
  )
    return;
  const call = value.update.toolCall;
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
  const runtime = geminiRuntime();
  if (
    !runtime ||
    runtime.profile.instanceId !== turn.instanceId ||
    !/^gemini-[a-zA-Z0-9._-]{1,128}$/.test(turn.model) ||
    turn.key.length < 6
  )
    throw invalid();
  turn.check();
  const assets = turn.assets;
  const signal = AbortSignal.any([turn.signal, AbortSignal.timeout(600000)]);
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
  let output: { text: string; responses: [] } | undefined;
  let failure: unknown;
  try {
    signal.throwIfAborted();
    receipt = directoryAsset;
    home = mkdtempSync(join(parent, "corax-gemini-"));
    inode = lstatSync(home).ino;
    receipt?.("created", { home, inode });
    const isolatedToolSource = `corax-disabled-${randomUUID()}`;
    const args = [
      "--acp",
      "--model",
      turn.model,
      "--approval-mode",
      approvalMode(turn.mode, turn.plan),
      // ACP receives no project or user MCP/extension configuration.
      "--extensions",
      isolatedToolSource,
      "--allowed-mcp-server-names",
      isolatedToolSource,
    ];
    let text = "";
    let stopReason: string | undefined;
    client = await AcpClient.start(runtime.executable, args, {
      cwd: turn.workspace,
      env: {
        PATH: env.PATH,
        HOME: home,
        GEMINI_CLI_HOME: home,
        TMPDIR: home,
        XDG_CONFIG_HOME: join(home, "config"),
        XDG_DATA_HOME: join(home, "data"),
        XDG_CACHE_HOME: join(home, "cache"),
        GEMINI_API_KEY: turn.key,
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
          cwd: turn.workspace,
          version: runtime.profile.runtimeVersion,
        };
        group = captureGroup(identity);
        processAsset?.("created", identity);
      },
      signal,
      onUpdate: (value) => {
        turn.check();
        const activity = toolActivity(value);
        if (activity) turn.activity(activity);
        const delta = textChunk(value);
        if (delta) {
          if (text.length + delta.length > 65536) throw invalid();
          text += delta;
        }
        if (
          record(value.update) &&
          value.update.sessionUpdate === "current_mode_update" &&
          turn.plan &&
          value.update.currentModeId !== "plan"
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
      permission: async (params) => {
        turn.check();
        const request = selectedAllow(params, turn.key);
        if (turn.plan || !request.allow) {
          if (!request.deny) return { outcome: "cancelled" };
          return {
            outcome: "selected",
            optionId: String(request.deny.optionId),
          };
        }
        return new Promise((resolve) =>
          turn.ask("Gemini tool", request.summary, (decision) =>
            resolve(
              decision === "accept"
                ? {
                    outcome: "selected",
                    optionId: String(request.allow!.optionId),
                  }
                : request.deny
                  ? {
                      outcome: "selected",
                      optionId: String(request.deny.optionId),
                    }
                  : { outcome: "cancelled" },
            ),
          ),
        );
      },
    });
    turn.check();
    const abort = () => client?.cancel();
    signal.addEventListener("abort", abort, { once: true });
    try {
      const result = await client.prompt(prompt, 600000);
      signal.throwIfAborted();
      turn.check();
      const terminal =
        typeof result.stopReason === "string" ? result.stopReason : stopReason;
      if (terminal !== "end_turn" || !text.trim())
        throw new ProviderFailure("provider_response");
    } finally {
      signal.removeEventListener("abort", abort);
      await client.close();
    }
    if (text.includes(turn.key)) throw invalid();
    output = { text: redactSensitiveText(text, 65536), responses: [] };
  } catch (error) {
    failure = error;
  } finally {
    try {
      await client?.close();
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
        rmSync(home, { recursive: true });
        receipt?.("removed");
      } else if (home) receipt?.("failed");
      else receipt?.("removed");
    } catch {
      failure = invalid();
    }
  }
  if (failure) throw failure;
  if (!output) throw invalid();
  return output;
}
