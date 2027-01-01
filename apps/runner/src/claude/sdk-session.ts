import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, lstatSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type {
  CanUseTool,
  Query,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { record, MAX_TURN_APPROVALS } from "@corax/protocol";
import { safeEnvironment } from "../codex/environment.js";
import {
  captureGroup,
  stopProcessTree,
  type AppServerIdentity,
} from "../codex/process-tree.js";
import { ProviderFailure } from "../providers/compatible.js";
import { redactSensitiveText } from "../security/redaction.js";
import { sessionGateway, type ClaudeBinding } from "./gateway.js";
import { claudeMode, claudeRuntime, type ClaudeTurn } from "./runtime.js";

export type SdkInput = {
  binding: ClaudeBinding;
  turn: ClaudeTurn;
  prompt: string;
};
const tools = ["Read", "Glob", "Grep", "Edit", "Write", "Bash"];
const invalid = () => new ProviderFailure("capability_unavailable");
const deny = { behavior: "deny", message: "Permission denied" } as const;

export async function openClaudeSdk(
  { workspace, instanceId, mode, assets }: ClaudeTurn,
  model: string,
) {
  const runtime = claudeRuntime();
  if (
    !runtime ||
    runtime.profile.instanceId !== instanceId ||
    runtime.profile.runtimeVersion !== "2.1.352"
  )
    throw invalid();
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  const input = new PassThrough({ objectMode: true });
  const prefix = join(
    assets?.instance.manifest.instanceDir ?? tmpdir(),
    "corax-claude-",
  );
  const directory = assets?.planClaudeAsset("directory", prefix);
  const home = mkdtempSync(prefix);
  const original = lstatSync(home);
  let gateway: Awaited<ReturnType<typeof sessionGateway>> | undefined;
  let listener: typeof directory, agent: typeof directory;
  let child: ChildProcessWithoutNullStreams | undefined;
  let identity: AppServerIdentity | undefined;
  let group: ReturnType<typeof captureGroup> = [];
  let channel: Query | undefined;
  let active: SdkInput | undefined;
  let nativeId: string | undefined;
  let stopping: Promise<void> | undefined;
  const pending = new Set<string>();
  const seen = new Set<string>();
  const permissionMode = claudeMode(mode, false, process.getuid?.() === 0);
  const check = (owner: SdkInput) => {
    if (active !== owner) throw new ProviderFailure("binding_changed");
    owner.binding.check();
  };
  const canUseTool: CanUseTool = async (name, args, options) => {
    const owner = active;
    const detail = JSON.stringify(args);
    const id = options.toolUseID;
    if (
      !owner ||
      !nativeId ||
      !gateway ||
      !id ||
      id.length > 256 ||
      seen.has(id) ||
      seen.size >= MAX_TURN_APPROVALS ||
      !tools.includes(name) ||
      detail.length > 4000 ||
      detail.includes(owner.binding.key) ||
      detail.includes(gateway.token) ||
      redactSensitiveText(detail, 4000) !== detail ||
      /\p{Cf}/u.test(detail)
    )
      return deny;
    check(owner);
    pending.add(id);
    seen.add(id);
    const signal = AbortSignal.any([
      options.signal,
      owner.binding.activeSignal,
    ]);
    try {
      const decision = await new Promise<boolean>((resolve) => {
        if (signal.aborted) return resolve(false);
        signal.addEventListener("abort", () => resolve(false), { once: true });
        owner.turn.ask(name, detail, (answer) => resolve(answer === "accept"));
      });
      check(owner);
      return decision && !signal.aborted
        ? { behavior: "allow", updatedInput: args }
        : deny;
    } finally {
      pending.delete(id);
    }
  };
  async function dispose() {
    input.end();
    channel?.close();
    const stopped =
      !child ||
      (identity &&
        (await stopProcessTree(child, identity, group).catch(() => false)));
    await gateway?.close();
    listener?.("removed");
    agent?.(stopped ? "removed" : "failed");
    const current = lstatSync(home, { throwIfNoEntry: false });
    if (
      !stopped ||
      !current?.isDirectory() ||
      current.dev !== original.dev ||
      current.ino !== original.ino
    ) {
      directory?.("failed");
      throw new ProviderFailure("provider_cleanup");
    }
    rmSync(home, { recursive: true, maxRetries: 6, retryDelay: 120 });
    directory?.("removed");
  }
  const close = () => (stopping ??= dispose());
  try {
    directory?.("created", { home, inode: original.ino });
    listener = assets?.planClaudeAsset("loopback_listener", "127.0.0.1");
    const proxy = await sessionGateway("messages");
    gateway = proxy;
    listener?.("created", { address: proxy.base, pid: process.pid });
    const safe = safeEnvironment("desktop");
    const env = {
      PATH: safe.PATH,
      SystemRoot: safe.SystemRoot,
      USERPROFILE: home,
      HOME: home,
      TEMP: home,
      TMP: home,
      TMPDIR: home,
      CLAUDE_CONFIG_DIR: join(home, "config"),
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      ANTHROPIC_BASE_URL: proxy.base,
      ANTHROPIC_API_KEY: proxy.token,
      NO_PROXY: "127.0.0.1",
    };
    const stream = query({
      prompt: input as AsyncIterable<SDKUserMessage>,
      options: {
        cwd: workspace,
        model,
        env,
        pathToClaudeCodeExecutable: runtime.executable,
        permissionMode,
        canUseTool:
          permissionMode === "bypassPermissions" ? undefined : canUseTool,
        tools,
        includePartialMessages: true,
        persistSession: false,
        settingSources: [],
        strictMcpConfig: true,
        extraArgs: { bare: null, "disable-slash-commands": null },
        spawnClaudeCodeProcess(options) {
          if (
            child ||
            options.command !== runtime.executable ||
            options.cwd !== workspace
          )
            throw invalid();
          agent = assets?.planClaudeAsset("process", runtime.executable);
          child = spawn(runtime.executable, options.args, {
            cwd: workspace,
            env,
            windowsHide: true,
            detached: process.platform !== "win32",
            shell: false,
            stdio: "pipe",
          });
          child.stderr.resume();
          child.stdin.on("error", () => child?.stdout.destroy());
          if (!child.pid) throw invalid();
          identity = {
            pid: child.pid,
            startedAt: new Date().toISOString(),
            processGroupId: process.platform === "win32" ? null : child.pid,
            parentPid: process.pid,
            cwd: workspace,
            executable: runtime.executable,
            version: runtime.profile.runtimeVersion,
          };
          group = captureGroup(identity);
          agent?.("created", { ...identity });
          return child;
        },
      },
    });
    channel = stream;
    async function send(owner: SdkInput) {
      const { binding, prompt, turn } = owner;
      if (
        active ||
        turn.instanceId !== instanceId ||
        mode !== turn.mode ||
        workspace !== turn.workspace ||
        binding.model !== model ||
        turn.textOnly ||
        turn.plan
      )
        throw invalid();
      binding.check();
      const marker = "[corax-turn:" + randomUUID() + "]";
      const signal = AbortSignal.any([
        binding.activeSignal,
        AbortSignal.timeout(600000),
      ]);
      const lease = proxy.activate(
        { ...binding, activeSignal: signal },
        marker,
      );
      const abort = () => stream.close();
      active = owner;
      signal.addEventListener("abort", abort, { once: true });
      try {
        input.write({
          type: "user",
          message: { role: "user", content: marker + "\n" + prompt },
          parent_tool_use_id: null,
          session_id: nativeId ?? "",
        } satisfies SDKUserMessage);
        while (true) {
          const next = await stream.next();
          check(owner);
          signal.throwIfAborted();
          const frame: unknown = next.value;
          if (next.done || !record(frame) || typeof frame.type !== "string")
            throw invalid();
          if (frame.type === "system" && frame.subtype === "init") {
            if (
              typeof frame.session_id !== "string" ||
              !frame.session_id ||
              (nativeId && nativeId !== frame.session_id) ||
              frame.model !== model ||
              frame.claude_code_version !== "2.1.352" ||
              (frame.permissionMode !== permissionMode &&
                frame.permissionMode !== "default")
            )
              throw invalid();
            nativeId = frame.session_id;
            if (
              frame.permissionMode === "default" &&
              mode !== "approval-required"
            )
              turn.supervised();
          }
          if (frame.type !== "stream_event" && frame.type !== "result")
            continue;
          if (
            !nativeId ||
            frame.session_id !== nativeId ||
            frame.parent_tool_use_id
          )
            throw invalid();
          if (frame.type === "stream_event") {
            const event = frame.event;
            if (
              record(event) &&
              event.type === "content_block_delta" &&
              record(event.delta) &&
              event.delta.type === "text_delta" &&
              typeof event.delta.text === "string"
            )
              turn.onDelta?.(event.delta.text);
            continue;
          }
          if (
            pending.size ||
            !lease.delivered() ||
            frame.subtype !== "success" ||
            frame.is_error !== false ||
            typeof frame.result !== "string" ||
            !frame.result.trim() ||
            frame.result.length > 131072 ||
            frame.result.includes(binding.key) ||
            frame.result.includes(proxy.token)
          )
            throw new ProviderFailure("provider_response");
          return {
            text: redactSensitiveText(frame.result, 131072),
            responses: [{ model, usage: null }],
          };
        }
      } finally {
        signal.removeEventListener("abort", abort);
        active = undefined;
        lease.end();
      }
    }
    return {
      send,
      close,
      alive: () =>
        !!child &&
        child.exitCode === null &&
        child.signalCode === null &&
        !stopping &&
        seen.size < MAX_TURN_APPROVALS,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
