import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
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
import { messagesGateway, type ClaudeBinding } from "./gateway.js";

export function claudeRuntime() {
  if (process.platform !== "darwin" && process.platform !== "win32") return;
  try {
    const env = safeEnvironment("desktop");
    const executable = resolveExecutable("claude", env, process.cwd());
    const file = statSync(executable);
    const version = execFileSync(executable, ["--version"], {
      cwd: tmpdir(),
      env,
      encoding: "utf8",
      timeout: 2500,
      windowsHide: true,
      maxBuffer: 4096,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (
      version !==
      (process.platform === "win32"
        ? "2.1.352 (Claude Code)"
        : "2.1.335 (Claude Code)")
    )
      return;
    const instanceId =
      "claude:" +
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
      runtime: "claude",
      runtimeVersion: version.split(" ")[0],
      capabilities: [
        "chatPermissions",
        "approvals",
        "interrupt",
        "plan",
        "tools",
        "stream",
      ],
    };
    return { profile, executable };
  } catch {
    return;
  }
}
export type ClaudeTurn = {
  live?: import("../providers/live-sessions.js").SessionTurn;
  assets?: import("../server/runner-assets.js").RunnerAssetRegistry;
  workspace: string;
  instanceId: string;
  textOnly?: boolean;
  onDelta?: (text: string) => void;
  mode: ChatPermissionMode;
  plan: boolean;
  ask: (
    tool: string,
    summary: string,
    callback: (decision: ApprovalDecision) => void,
  ) => void;
  supervised: () => void;
};
export function claudeMode(
  mode: ChatPermissionMode,
  plan: boolean,
  restricted = false,
) {
  if (plan) return "plan";
  if (restricted && (mode === "full-access" || mode === "auto"))
    return "default";
  return (
    {
      "approval-required": "default",
      "auto-accept-edits": "acceptEdits",
      auto: "auto",
      "full-access": "bypassPermissions",
    } as const
  )[mode];
}
const invalid = () => new ProviderFailure("capability_unavailable");
async function* lines(stream: NodeJS.ReadableStream) {
  let pending = "";
  stream.setEncoding("utf8");
  for await (const part of stream) {
    pending += part;
    if (pending.length > 2_097_152) throw invalid();
    let i;
    while ((i = pending.indexOf("\n")) >= 0) {
      const line = pending.slice(0, i);
      pending = pending.slice(i + 1);
      if (line.trim()) yield JSON.parse(line) as unknown;
    }
  }
}
export async function runClaude(
  binding: ClaudeBinding,
  turn: ClaudeTurn,
  prompt: string,
) {
  const runtime = claudeRuntime();
  if (!runtime || runtime.profile.instanceId !== turn.instanceId)
    throw invalid();
  binding.check();
  const signal = AbortSignal.any([
    binding.activeSignal,
    AbortSignal.timeout(600000),
  ]);
  const assets = turn.assets;
  const listener = assets?.planClaudeAsset(
    "loopback_listener",
    "planned:127.0.0.1",
  );
  const gateway = await messagesGateway(binding, signal);
  const parent = assets?.instance.manifest.instanceDir ?? tmpdir();
  let receipt:
    | ReturnType<NonNullable<ClaudeTurn["assets"]>["planClaudeAsset"]>
    | undefined;
  let inode: number | undefined;
  let safeToRemove = true;
  let home: string | undefined;
  try {
    listener?.("created", { address: gateway.base, pid: process.pid });
    const prefix = join(parent, "corax-claude-");
    receipt = assets?.planClaudeAsset("directory", prefix);
    home = mkdtempSync(prefix);
    inode = lstatSync(home).ino;
    receipt?.("created", { home, inode });
    const mode = claudeMode(
      turn.textOnly ? "approval-required" : turn.mode,
      turn.plan,
      process.getuid?.() === 0,
    );
    const env = safeEnvironment("desktop");
    signal.throwIfAborted();
    const agent = assets?.planClaudeAsset("process", runtime.executable);
    const child = spawn(
      runtime.executable,
      [
        "--bare",
        "-p",
        "--verbose",
        ...(turn.onDelta ? ["--include-partial-messages"] : []),
        "--output-format",
        "stream-json",
        "--input-format",
        "stream-json",
        "--permission-prompt-tool",
        "stdio",
        "--tools",
        turn.textOnly
          ? ""
          : turn.plan
            ? "Read,Glob,Grep"
            : "Read,Glob,Grep,Edit,Write,Bash",
        "--permission-mode",
        mode,
        "--no-session-persistence",
        "--strict-mcp-config",
        "--disable-slash-commands",
        "--model",
        binding.model,
      ],
      {
        cwd: turn.textOnly ? home : turn.workspace,
        env: {
          PATH: env.PATH,
          SystemRoot: env.SystemRoot,
          USERPROFILE: home,
          TEMP: home,
          TMP: home,
          HOME: home,
          TMPDIR: home,
          CLAUDE_CONFIG_DIR: join(home, "config"),
          CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
          ANTHROPIC_BASE_URL: gateway.base,
          ANTHROPIC_API_KEY: gateway.token,
          NO_PROXY: "127.0.0.1",
        },
        windowsHide: true,
        detached: process.platform !== "win32",
        shell: false,
        stdio: "pipe",
      },
    );
    child.on("error", () => child.stdout.destroy());
    child.stderr.resume();
    child.stdin.on("error", () => child.stdout.destroy(invalid()));
    if (!child.pid) throw invalid();
    const identity = {
      pid: child.pid,
      processGroupId: process.platform === "win32" ? null : child.pid,
      startedAt: new Date().toISOString(),
      executable: runtime.executable,
      parentPid: process.pid,
      cwd: turn.textOnly ? home : turn.workspace,
      version: runtime.profile.runtimeVersion,
    };
    safeToRemove = false;
    const group = captureGroup(identity);
    let abortTimer: NodeJS.Timeout | undefined;
    const pending = new Set<string>();
    const abort = () => {
      // Let the CLI settle the outstanding control RPC before closing stdio.
      if (child.stdin.writable) {
        child.stdin.write(
          JSON.stringify({
            type: "control_request",
            request_id: "stop",
            request: { subtype: "interrupt" },
          }) + "\n",
        );
        for (const request_id of pending)
          child.stdin.write(
            JSON.stringify({
              type: "control_response",
              response: {
                subtype: "success",
                request_id,
                response: {
                  behavior: "deny",
                  message: "Interrupted",
                  interrupt: true,
                },
              },
            }) + "\n",
          );
      }
      abortTimer = setTimeout(() => child.stdout.destroy(invalid()), 750);
    };
    signal.addEventListener("abort", abort, { once: true });
    let answer: string | undefined;
    let cleaned = false;
    try {
      agent?.("created", identity);
      const seen = new Set<string>();

      let initialized = false;
      const send = (frame: unknown) => {
        signal.throwIfAborted();
        binding.check();
        if (!child.stdin.writable) throw invalid();
        child.stdin.write(JSON.stringify(frame) + "\n");
      };
      send({ type: "user", message: { role: "user", content: prompt } });
      for await (const frame of lines(child.stdout)) {
        if (signal.aborted) {
          if (record(frame) && frame.type === "result") break;
          continue;
        }
        if (!record(frame)) throw invalid();
        binding.check();
        if (frame.type === "system" && frame.subtype === "init") {
          if (initialized || frame.model !== binding.model) throw invalid();
          initialized = true;
          if (
            frame.permissionMode !== mode &&
            !(frame.permissionMode === "default" && !turn.plan)
          )
            throw invalid();
          if (
            frame.permissionMode === "default" &&
            turn.mode !== "approval-required"
          )
            turn.supervised();
          continue;
        }
        if (
          frame.type === "stream_event" &&
          initialized &&
          record(frame.event)
        ) {
          const { type, delta } = frame.event;
          if (
            type === "content_block_delta" &&
            record(delta) &&
            delta.type === "text_delta" &&
            typeof delta.text === "string"
          )
            turn.onDelta?.(delta.text);
          continue;
        }
        if (frame.type === "control_request") {
          if (turn.textOnly) throw invalid();
          const id = frame.request_id;
          const req = frame.request;
          if (
            !initialized ||
            typeof id !== "string" ||
            !id ||
            id.length > 128 ||
            seen.has(id) ||
            seen.size >= 512 ||
            !record(req) ||
            req.subtype !== "can_use_tool" ||
            !record(req.input) ||
            typeof req.tool_name !== "string"
          )
            throw invalid();
          seen.add(id);
          pending.add(id);
          const respond = (decision: ApprovalDecision) => {
            if (!pending.delete(id)) throw invalid();
            send({
              type: "control_response",
              response: {
                subtype: "success",
                request_id: id,
                response:
                  decision === "accept"
                    ? { behavior: "allow", updatedInput: req.input }
                    : { behavior: "deny", message: "Permission denied" },
              },
            });
          };
          const detail = JSON.stringify(req.input);
          if (
            turn.plan ||
            !["Bash", "Edit", "Write", "Read", "Glob", "Grep"].includes(
              req.tool_name,
            ) ||
            detail.length > 4000 ||
            detail.includes(binding.key) ||
            detail.includes(gateway.token) ||
            redactSensitiveText(detail, 4000) !== detail ||
            /\p{Cf}/u.test(detail)
          )
            respond("decline");
          else turn.ask(req.tool_name, detail, respond);
        } else if (frame.type === "control_cancel_request") throw invalid();
        else if (frame.type === "result") {
          if (
            !initialized ||
            pending.size ||
            frame.is_error !== false ||
            frame.subtype !== "success" ||
            typeof frame.result !== "string" ||
            !frame.result.trim() ||
            frame.result.length > 131072 ||
            frame.result.includes(gateway.token) ||
            frame.result.includes(binding.key)
          )
            throw new ProviderFailure("provider_response");
          answer = redactSensitiveText(frame.result, 131072);
          break;
        }
      }
    } finally {
      clearTimeout(abortTimer);
      signal.removeEventListener("abort", abort);
      cleaned = await stopProcessTree(child, identity, group);
      safeToRemove = cleaned;
      agent?.(cleaned ? "removed" : "failed");
    }
    if (!cleaned || !answer || !gateway.delivered()) throw invalid();
    return { text: answer, responses: [{ model: binding.model, usage: null }] };
  } finally {
    try {
      await gateway.close();
      listener?.("removed");
    } finally {
      if (
        home &&
        safeToRemove &&
        lstatSync(home).ino === inode &&
        lstatSync(home).isDirectory()
      ) {
        rmSync(home, { recursive: true });
        receipt?.("removed");
      } else if (home) receipt?.("failed");
    }
  }
}
