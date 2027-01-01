import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { lstatSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { antigravityModel, grokModel, record } from "@corax/protocol";
import { AcpClient, type PermissionRequest } from "./client.js";
import { sessionGateway, type ClaudeBinding } from "../claude/gateway.js";
import {
  captureGroup,
  stopProcessTree,
  type AppServerIdentity,
} from "../codex/process-tree.js";
import { grokPermission } from "../grok/session.js";
import { antigravityRuntime } from "../antigravity/runtime.js";
import type { ApprovalDecision } from "@corax/protocol";
import type { RunnerAssetRegistry } from "../server/runner-assets.js";
import { ProviderFailure } from "../providers/compatible.js";
import type { SessionTurn } from "../providers/live-sessions.js";
import { redactSensitiveText } from "../security/redaction.js";
import { ApprovedFiles } from "../workspace/approved-files.js";
import { grokRuntime } from "../grok/runtime.js";
import { grokAccount } from "../grok/relay.js";

export type ProjectTurn = {
  instanceId: string;
  workspace: string;
  assets?: RunnerAssetRegistry;
  live: SessionTurn;
  onDelta?: (text: string) => void;
  ask: (
    tool: string,
    summary: string,
    reply: (decision: ApprovalDecision) => void,
  ) => void;
};
export type ProjectInput = {
  agent: "grok-build" | "antigravity";
  binding: ClaudeBinding;
  turn: ProjectTurn;
  prompt: string;
};

export async function openProjectSession(first: ProjectInput) {
  const { assets, workspace, instanceId } = first.turn;
  const { model, base, key, request, activeSignal } = first.binding;
  const files = new ApprovedFiles(workspace);
  const agentId = first.agent;
  const isolated = agentId === "antigravity";
  const runtime = isolated
    ? antigravityRuntime(workspace)
    : grokRuntime(workspace);
  if (
    !runtime ||
    runtime.profile.instanceId !== instanceId ||
    model !== (isolated ? antigravityModel : grokModel)
  )
    throw new ProviderFailure("binding_changed");
  first.binding.check();
  const account = isolated
    ? undefined
    : await grokAccount(base, key, request, activeSignal);
  first.binding.check();
  const plan = (
    kind: "directory" | "loopback_listener" | "process",
    path: string,
  ) => assets?.planClaudeAsset(kind, path, agentId);
  const prefix = join(
    assets?.instance.manifest.instanceDir ?? tmpdir(),
    `corax-${agentId}-`,
  );
  const directory = plan("directory", prefix);
  const home = mkdtempSync(prefix);
  const original = lstatSync(home);
  let listener: ReturnType<typeof plan>, agent: ReturnType<typeof plan>;
  let gateway: Awaited<ReturnType<typeof sessionGateway>> | undefined;
  let child: ChildProcessWithoutNullStreams | undefined,
    identity: AppServerIdentity | undefined;
  let group: ReturnType<typeof captureGroup> = [];
  let client: AcpClient | undefined;
  let active:
    | {
        ask: PermissionRequest;
        update: (data: Record<string, unknown>) => void;
      }
    | undefined;
  async function close() {
    active = undefined;
    await client?.close();
    const cleaned =
      !child ||
      (!!identity &&
        (await stopProcessTree(child, identity, group).catch(() => false)));
    agent?.(cleaned ? "removed" : "failed");
    let closed = true;
    await gateway?.close().catch(() => {
      closed = false;
    });
    listener?.(closed ? "removed" : "failed");
    const current = lstatSync(home, { throwIfNoEntry: false });
    try {
      if (
        !cleaned ||
        !current?.isDirectory() ||
        original.ino !== current.ino ||
        original.dev !== current.dev
      )
        throw Error();
      rmSync(home, { recursive: true, maxRetries: 5, retryDelay: 100 });
    } catch {
      directory?.("failed");
      throw new ProviderFailure("provider_cleanup");
    }
    directory?.("removed");
    if (!closed) throw new ProviderFailure("provider_cleanup");
  }
  try {
    directory?.("created", { path: home, inode: original.ino });
    listener = plan("loopback_listener", "127.0.0.1");
    const proxy = account
      ? await sessionGateway("responses", { model, account })
      : await sessionGateway("gemini", undefined, true);
    const cwd = isolated ? home : workspace;
    gateway = proxy;
    listener?.("created", { address: proxy.base, pid: process.pid });
    const url = proxy.base + "/v1";
    const closed = "http://127.0.0.1:1";
    agent = plan("process", runtime.executable);
    first.binding.check();
    const connection = await AcpClient.start(
      runtime.executable,
      isolated
        ? ["acp"]
        : [
            "agent",
            "--no-leader",
            "--cli-chat-proxy-base-url",
            url,
            "--xai-api-base-url",
            url,
            "--model",
            model,
            "stdio",
          ],
      {
        cwd,
        runtime: agentId,
        version: runtime.profile.runtimeVersion,
        signal: activeSignal,
        env: {
          SystemRoot: process.env.SystemRoot,
          PATH: join(process.env.SystemRoot ?? "C:/Windows", "System32"),
          USERPROFILE: home,
          HOME: home,
          APPDATA: home,
          LOCALAPPDATA: home,
          GROK_HOME: join(home, ".grok"),
          TEMP: home,
          TMP: home,
          XDG_CONFIG_HOME: home,
          NO_PROXY: "127.0.0.1",
          HTTP_PROXY: closed,
          HTTPS_PROXY: closed,
          ALL_PROXY: closed,
          DO_NOT_TRACK: "1",
          ...(isolated
            ? {
                GEMINI_API_KEY: proxy.token,
                GOOGLE_API_KEY: proxy.token,
                GOOGLE_GEMINI_BASE_URL: proxy.base,
                GOOGLE_API_BASE_URL: proxy.base,
                GEMINI_API_BASE_URL: proxy.base,
              }
            : { XAI_API_KEY: proxy.token }),
        },
        onSpawn(proc) {
          child = proc as ChildProcessWithoutNullStreams;
          identity = {
            pid: proc.pid!,
            parentPid: process.pid,
            processGroupId: null,
            startedAt: new Date().toISOString(),
            executable: runtime.executable,
            cwd,
            version: runtime.profile.runtimeVersion,
          };
          group = captureGroup(identity);
          agent?.("created", { ...identity });
        },
        onUpdate: (data) => active?.update(data),
        permission: async (params) =>
          active ? active.ask(params) : { outcome: "cancelled" },
      },
    );
    client = connection;
    if (
      connection.sessionModels?.current !==
        (isolated ? model + "-high" : model) ||
      (!isolated && connection.sessionModels.count !== 1)
    )
      throw new ProviderFailure("binding_changed");
    return {
      alive: () => connection.alive,
      close,
      async send(input: ProjectInput) {
        const { binding, turn } = input;
        binding.check();
        files.check();
        if (
          input.agent !== agentId ||
          turn.workspace !== workspace ||
          turn.instanceId !== instanceId ||
          model !== binding.model ||
          base !== binding.base ||
          key !== binding.key
        )
          throw new ProviderFailure("binding_changed");
        const marker = "[corax-turn:" + randomUUID() + "]";
        let failed = false;
        const lease = proxy.activate(binding, marker, () => {
          failed = true;
          connection.cancel();
        });
        const abort = () => connection.cancel();
        binding.activeSignal.addEventListener("abort", abort, { once: true });
        let text = "";
        active = {
          ask: isolated
            ? async () => ({ outcome: "cancelled" })
            : grokPermission(input, files, proxy.token),
          update(data) {
            const update = data.update;
            if (
              !record(update) ||
              update.sessionUpdate !== "agent_message_chunk"
            )
              return;
            binding.check();
            const content = update.content;
            if (
              !record(content) ||
              content.type !== "text" ||
              typeof content.text !== "string" ||
              content.text.length + text.length > 65536
            )
              throw new ProviderFailure("provider_response");
            text += content.text;
            turn.onDelta?.(content.text);
          },
        };
        try {
          const result = await connection.prompt(
            marker + "\n" + input.prompt,
            600000,
          );
          binding.check();
          if (result.stopReason === "cancelled")
            throw Error("executor_interrupted");
          if (
            result.stopReason !== "end_turn" ||
            !text.trim() ||
            text.includes(proxy.token) ||
            text.includes(key) ||
            !lease.delivered()
          )
            throw new ProviderFailure("provider_response");
          return {
            text: redactSensitiveText(text, 65536),
            responses: [{ model, usage: null }],
          };
        } catch (error) {
          if (failed) throw new ProviderFailure("provider_response");
          throw error;
        } finally {
          active = undefined;
          lease.end();
          binding.activeSignal.removeEventListener("abort", abort);
        }
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
