import { randomBytes } from "node:crypto";
import { createBridge, type Client } from "./bridge.js";
import { Providers } from "../providers/service.js";
import { providerDatabasePath } from "../persistence/session-repository.js";
import { CORAX_VERSION } from "../config/index.js";
import type { CoraxCommand } from "@corax/protocol";

type ProviderServerOptions = {
  projectRoot: string;
  instanceId: string;
  desktop: boolean;
  token?: string;
  requestedPort?: number;
};

export type ProviderServer = {
  port: number;
  token: string;
  close: () => Promise<void>;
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
  const providers = new Providers(
    undefined,
    undefined,
    undefined,
    providerDatabasePath(options.projectRoot),
  );
  const execute = async (
    command: CoraxCommand,
  ): Promise<Record<string, unknown>> => {
    if (command.type === "agent.auth")
      return { ok: true, agentAuth: { agent: "codex", state: "unavailable" } };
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
    instanceId: options.instanceId,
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
    return {
      port: address.port,
      token,
      close: async () => {
        if (closed) return;
        closed = true;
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
