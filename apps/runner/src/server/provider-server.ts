import { randomBytes, randomUUID } from "node:crypto";
import { createBridge, type Client } from "./bridge.js";
import { Providers } from "../providers/service.js";
import { providerDatabasePath } from "../persistence/session-repository.js";
import { CORAX_VERSION } from "../config/index.js";
import { CodexAppServer, safeEnvironment } from "../codex/app-server.js";
import { classifyModelAgent, type LocalProviderInfo } from "@corax/protocol";
import { discoverClaudeCode } from "../providers/claude-discovery.js";
import { discoverLocalApiModels } from "../providers/local-api-discovery.js";
import {
  registerAsset,
  updateAsset,
  type DevInstance,
} from "../isolation/manifest.js";
import type { CoraxCommand } from "@corax/protocol";

type ProviderServerOptions = {
  projectRoot: string;
  instance: DevInstance;
  desktop: boolean;
  restoreChannels?: boolean;
  token?: string;
  requestedPort?: number;
};

export type ProviderServer = {
  port: number;
  token: string;
  close: () => Promise<void>;
  readonly instance: DevInstance;
};

function tokenValue(value?: string) {
  if (value !== undefined && !/^[a-f0-9]{48}$/.test(value))
    throw new Error("invalid_launch");
  return value ?? randomBytes(24).toString("hex");
}

export async function startProviderServer(
  options: ProviderServerOptions,
): Promise<ProviderServer> {
  const clients = new Set<Client>();
  const token = tokenValue(options.token);
  let currentInstance = options.instance;
  const providers = new Providers(
    undefined,
    undefined,
    undefined,
    providerDatabasePath(options.projectRoot),
    async (): Promise<LocalProviderInfo[]> => {
      const candidates = await discoverLocalApiModels(
        undefined,
        options.projectRoot,
      );
      if (candidates.some((candidate) => candidate.id === "codex")) {
        if (!candidates.some((candidate) => candidate.id === "claude-code")) {
          try {
            candidates.push(discoverClaudeCode(undefined, options.projectRoot));
          } catch {
            /* The API candidate is enough when the public settings fallback is unavailable. */
          }
        }
        return candidates;
      }
      const assetId = `${currentInstance.manifest.instanceId}:provider-discovery:${randomUUID()}`;
      currentInstance = registerAsset(currentInstance, {
        assetId,
        assetType: "process",
        scope: "app",
        locator: "command:codex app-server --listen stdio:// (discovery)",
        createdBy: `corax/${CORAX_VERSION}`,
        createdAt: new Date().toISOString(),
        owner: "corax_owned",
        creationIntentId: assetId,
        expectedIdentity: {
          parentPid: process.pid,
          executable: "codex",
          status: "planned",
        },
        dependencies: [`${currentInstance.manifest.instanceId}:instance-dir`],
        cleanupPolicy: "terminate_verified_process_tree",
        userData: false,
        secretBearing: false,
        status: "planned",
      });
      const codex = new CodexAppServer({
        cwd: options.projectRoot,
        env: safeEnvironment(options.desktop ? "desktop" : "dev-isolated"),
      });
      let codexCandidate: LocalProviderInfo | undefined;
      let codexError: unknown;
      try {
        await codex.start((identity) => {
          currentInstance = updateAsset(currentInstance, assetId, {
            locator: `pid:${identity.pid}`,
            expectedIdentity: identity,
            status: "created",
          });
        });
        const models = await codex.listModels();
        const modelAgents = Object.fromEntries(
          models.map((model) => [model.id, classifyModelAgent(model.id)]),
        );
        const identity = codex.identity;
        if (!identity || !models.length)
          throw new Error("provider_discovery_empty");
        codexCandidate = {
          id: "codex",
          name: "Codex",
          executable: identity.executable,
          version: identity.version,
          models: models.map((model) => model.id),
          modelAgents,
        };
      } catch (error) {
        codexError = error;
      } finally {
        const stopped = await codex.stop().catch(() => false);
        currentInstance = updateAsset(currentInstance, assetId, {
          status: stopped ? "removed" : "failed",
        });
      }
      if (codexCandidate) candidates.push(codexCandidate);
      if (!candidates.some((candidate) => candidate.id === "claude-code")) {
        try {
          candidates.push(discoverClaudeCode(undefined, options.projectRoot));
        } catch {
          /* A missing or invalid Claude config does not hide a valid Codex source. */
        }
      }
      if (!candidates.length)
        throw codexError ?? new Error("provider_discovery_empty");
      return candidates;
    },
  );
  const execute = async (
    command: CoraxCommand,
  ): Promise<Record<string, unknown>> => {
    if (command.type === "agent.auth")
      return { ok: true, agentAuth: { agent: "codex", state: "unavailable" } };
    if (command.type === "channel.manage")
      return providers.manageChannels(command);
    if (command.type !== "provider.manage")
      return {
        ok: false,
        error: {
          code: "capability_unavailable",
          message: "This connection only manages Corax application providers",
        },
      };
    return providers.command(command, (id) => {
      if (id === "codex") return true;
      if (id === "api:deepseek")
        return Boolean(process.env.DEEPSEEK_API_KEY?.trim());
      return Boolean(providers.resolve(id));
    });
  };
  const bridge = createBridge({
    desktop: options.desktop,
    clients,
    token,
    execute,
    workspace: options.projectRoot,
    instanceId: options.instance.manifest.instanceId,
    codexVersion: "unknown",
    scope: "corax",
    state: () => "ready",
  });
  let closed = false;
  try {
    await new Promise<void>((resolve, reject) => {
      bridge.server.once("error", reject);
      bridge.server.listen(options.requestedPort ?? 4310, "127.0.0.1", resolve);
    });
    const address = bridge.server.address();
    if (!address || typeof address === "string")
      throw new Error("provider_runner_start_failed");
    if (options.desktop || options.restoreChannels) providers.restoreChannels();
    return {
      port: address.port,
      token,
      close: async () => {
        if (closed) return;
        closed = true;
        providers.stop();
        try {
          for (const client of clients)
            client.socket.close(1000, "Provider runner closed");
          await new Promise<void>((resolve) => {
            bridge.websocket.close(() => resolve());
          });
          await new Promise<void>((resolve, reject) => {
            bridge.server.close((error) => (error ? reject(error) : resolve()));
          });
        } finally {
          providers.close();
        }
      },
      get instance() {
        return currentInstance;
      },
    };
  } catch (error) {
    providers.close();
    await new Promise<void>((resolve) => {
      try {
        bridge.websocket.close(() => resolve());
      } catch {
        resolve();
      }
    });
    await new Promise<void>((resolve) => {
      try {
        bridge.server.close(() => resolve());
      } catch {
        resolve();
      }
    });
    throw new Error(`${CORAX_VERSION}: provider_runner_start_failed`, {
      cause: error,
    });
  }
}
