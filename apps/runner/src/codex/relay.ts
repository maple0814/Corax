import { randomUUID } from "node:crypto";
import { mkdirSync, lstatSync, rmSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { relayMcpOverrides } from "./mcp-config.js";
import { join } from "node:path";
import { decodeActivity } from "./activity.js";
import type { ActivityInput } from "../domain/activity/turn-activity.js";
import {
  MAX_TURN_APPROVALS,
  record,
  type ChatPermission,
  type ApprovalDecision,
} from "@corax/protocol";
import type { RunnerAssetRegistry } from "../server/runner-assets.js";
import { sessionGateway, type ClaudeBinding } from "../claude/gateway.js";
import { ProviderFailure, type PublishText } from "../providers/compatible.js";
import { CodexAppServer, type CodexServerRequest } from "./app-server.js";
import { safeEnvironment } from "./environment.js";
import { candidate } from "./candidate.js";
import { resolveExecutable } from "./process-tree.js";

export type CliScope = {
  disabledMcp?: string[];
  assets?: RunnerAssetRegistry;
  workspace: string;
  codexUserHome?: string;
  unassociated?: boolean;
};
export type RelayChat = {
  live?: import("../providers/live-sessions.js").SessionTurn;
  permission: ChatPermission;
  activity: (input: ActivityInput) => void;
  ask: (
    request: CodexServerRequest,
    thread: string,
    turn: string,
    reply: (decision: ApprovalDecision) => void,
  ) => void;
  check: () => void;
};
type VerifiedChat = RelayChat & {
  verify: (path: string, version?: string) => boolean;
};
type Worker = {
  bound: import("../harness/worker.js").Bound;
  verify: VerifiedChat["verify"];
};
export type RelayInput = {
  binding: ClaudeBinding;
  prompt: string;
  publish?: PublishText;
  chat?: VerifiedChat;
};
export async function runCodexRelay(
  binding: ClaudeBinding,
  scope: CliScope,
  prompt: string,
  publish?: PublishText,
  userConversation = false,
  chat?: VerifiedChat,
  worker?: Worker,
) {
  binding.check();
  chat?.check();
  const driver = await openCodexRelay(
    scope,
    binding.model,
    userConversation,
    !!chat,
    chat?.verify ?? worker?.verify,
    worker?.bound,
  );
  try {
    return await driver.send({ binding, prompt, publish, chat });
  } finally {
    await driver.close();
  }
}

export async function openCodexRelay(
  scope: CliScope,
  model: string,
  userConversation: boolean,
  permissions: boolean,
  verify?: VerifiedChat["verify"],
  worker?: Worker["bound"],
) {
  const env = safeEnvironment("desktop");
  const executable = resolveExecutable("codex", env, scope.workspace);
  if (
    (permissions &&
      (!userConversation || scope.unassociated || !verify?.(executable))) ||
    (worker &&
      (userConversation ||
        scope.unassociated ||
        !verify?.(executable, "0.180.0")))
  )
    throw new ProviderFailure("binding_changed");
  const root = join(tmpdir(), "corax-codex-" + randomUUID());
  const plan = (
    kind: "directory" | "process" | "loopback_listener",
    locator: string,
  ) => scope.assets?.planClaudeAsset(kind, locator, "codex");
  const directory = plan("directory", root);
  mkdirSync(root, { mode: 0o700 });
  const original = lstatSync(root);
  let gateway: Awaited<ReturnType<typeof sessionGateway>> | undefined;
  let server: CodexAppServer | undefined;
  let listener: ReturnType<typeof plan>, child: ReturnType<typeof plan>;
  let clean = true;
  let cleanUp: Promise<void> | undefined;
  async function dispose() {
    if (server) clean = await server.stop().catch(() => false);
    if (gateway)
      await gateway.close().catch(() => {
        clean = false;
      });
    listener?.(clean ? "removed" : "failed");
    child?.(clean ? "removed" : "failed");
    const current = lstatSync(root, { throwIfNoEntry: false });
    if (
      !current?.isDirectory() ||
      current.dev !== original.dev ||
      current.ino !== original.ino
    )
      clean = false;
    if (clean)
      try {
        rmSync(root, { recursive: true, maxRetries: 4, retryDelay: 100 });
      } catch {
        clean = false;
      }
    directory?.(clean ? "removed" : "failed");
    if (!clean) throw new ProviderFailure("provider_cleanup");
  }
  const close = () => (cleanUp ??= dispose());
  try {
    directory?.("created", { path: root });
    listener = plan("loopback_listener", "127.0.0.1");
    const proxy = await sessionGateway("responses");
    gateway = proxy;
    listener?.("created", { address: gateway.base, pid: process.pid });
    child = plan("process", executable);
    const cwd = worker ? join(root, "work") : scope.workspace;
    if (worker) mkdirSync(cwd, { mode: 0o700 });
    const client = new CodexAppServer({
      cwd,
      executable,
      env: {
        ...env,
        ...(userConversation
          ? scope.codexUserHome
            ? { CODEX_HOME: scope.codexUserHome }
            : {}
          : { CODEX_HOME: root }),
        TMPDIR: root,
        TMP: root,
        TEMP: root,
        CORAX_RELAY_TOKEN: gateway.token,
        NO_PROXY: "127.0.0.1",
      },
      relay: {
        disabledMcp: relayMcpOverrides(
          scope.disabledMcp,
          userConversation
            ? (scope.codexUserHome ??
                env.CODEX_HOME ??
                join(homedir(), ".codex"))
            : root,
          cwd,
        ),
        base: gateway.base,
        permissions,
        model,
        provider: "corax_" + randomUUID().replaceAll("-", ""),
      },
    });
    server = client;
    client.on("requestConflict", () => {
      void client.stop();
    });
    const deny = (req: CodexServerRequest) =>
      client.rejectServerRequest(req.id);
    client.on("request", deny);
    await server.start((identity) => child?.("created", { ...identity }));
    const version = server.identity?.version;
    if (version !== "0.180.0" && version !== "0.177.4")
      throw new ProviderFailure("capability_unavailable");
    if (verify && !verify(executable, version))
      throw new ProviderFailure("binding_changed");
    const thread = userConversation
      ? await server.startThread(scope.workspace, false, "user")
      : await server.startThread(cwd, true);
    if (server.threadModel(thread.id) !== model)
      throw new ProviderFailure("binding_changed");
    async function send({ binding, chat, prompt, publish }: RelayInput) {
      const { activeSignal } = binding;
      const check = () => {
        binding.check();
        chat?.check();
        if (
          (worker &&
            (version !== "0.180.0" || !verify?.(executable, version))) ||
          binding.model !== model ||
          permissions !== !!chat ||
          (chat &&
            (!userConversation ||
              scope.unassociated ||
              !chat.verify(executable, version)))
        )
          throw new ProviderFailure("binding_changed");
      };
      check();
      const marker = chat?.live
        ? "[corax-turn:" + randomUUID() + "]"
        : undefined;
      const lease = proxy.activate({ ...binding, check }, marker);
      let native: { nativeThread: string; nativeTurn: string } | undefined;
      const seen = new Set<number | string>();
      const request = (req: CodexServerRequest) => {
        if (
          !chat ||
          !native ||
          seen.size >= MAX_TURN_APPROVALS ||
          seen.has(req.id) ||
          (req.method !== "item/commandExecution/requestApproval" &&
            req.method !== "item/fileChange/requestApproval")
        )
          return client.rejectServerRequest(req.id);
        seen.add(req.id);
        try {
          check();
          const owner = native;
          chat.ask(req, owner.nativeThread, owner.nativeTurn, (decision) => {
            if (native !== owner) throw new ProviderFailure("binding_changed");
            try {
              check();
              client.respondToServerRequest(req.id, { decision });
            } catch (error) {
              void client.stop();
              throw error;
            }
          });
        } catch {
          client.rejectServerRequest(req.id);
        }
      };
      const notification = (event: import("./rpc.js").CodexNotification) => {
        const p = event.params;
        if (
          native &&
          event.method === "item/agentMessage/delta" &&
          record(p) &&
          p.threadId === thread.id &&
          p.turnId === native.nativeTurn &&
          typeof p.delta === "string" &&
          !p.delta.includes(binding.key)
        ) {
          try {
            check();
            publish?.(p.delta);
          } catch {
            void client.stop();
          }
        }
      };
      client.off("request", deny);
      client.on("request", request);
      client.on("notification", notification);
      try {
        const text = await candidate(
          client,
          thread.id,
          model,
          marker ? marker + "\n" + prompt : prompt,
          activeSignal,
          (ids, steer) => {
            check();
            native = ids;
            worker?.(ids, steer);
          },
          worker
            ? (turn, text) => {
                check();
                return client.steerRelayWorker(thread.id, turn, text);
              }
            : undefined,
          chat && {
            mode: chat.permission.mode,
            activity(event) {
              const input = decodeActivity(event, scope.workspace);
              if (!input) return;
              chat.check();
              activeSignal.throwIfAborted();
              chat.activity(input);
            },
          },
        );
        check();
        if (!lease.delivered() || text.includes(binding.key))
          throw new ProviderFailure("provider_response");
        return { text, responses: [{ model, usage: null }] };
      } finally {
        native = undefined;
        lease.end();
        client.off("request", request);
        client.on("request", deny);
        client.off("notification", notification);
      }
    }
    return { alive: () => client.isRunning && !cleanUp, send, close };
  } catch (error) {
    await close();
    throw error;
  }
}
