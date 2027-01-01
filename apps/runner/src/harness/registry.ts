import {
  relayProfile,
  remoteAgent,
  relayWorkerVersion,
  isCodexRelayInstance,
} from "@corax/protocol";
import type { CodexAppServerPort } from "../codex/app-server.js";
import type { Providers } from "../providers/service.js";
import type { Binding } from "./worker.js";
import { remoteHarness, textHarness } from "./text.js";
import { rootIdentity } from "../workspace/approved-files.js";
export function registry(
  root: string,
  codex: CodexAppServerPort,
  model: string,
  providers?: Providers,
  additional?: string,
  worktree?: import("@corax/protocol").PlanWorktree,
): Binding[] {
  const common = {
    ...(worktree ? { worktree } : {}),
    workspacePolicy: "exclusive-root",
    approvalPolicy: "reviewed-only",
    rootIdentity: rootIdentity(root),
    concurrency: 2,
    capabilities: ["read", "create"] as const,
  };
  const bindings: Binding[] = [
    {
      profile: {
        ...common,
        id: "checksum",
        provider: "local",
        harness: "checksum",
        model: "sha256",
        version: "1",
        capabilities: ["read"],
      },
      adapter: {
        async execute() {
          return { summary: "SHA-256", files: [] };
        },
      },
    },
  ];
  if (model.startsWith("remote:")) {
    for (const [id, ref] of [
      ["custom2", additional],
      ["custom", model],
    ] as const) {
      if (!ref) continue;
      const match = providers?.resolve(ref);
      if (!match || !providers) continue;
      const agent = remoteAgent(ref);
      if (agent === "grok-build" || agent === "antigravity") continue;
      const profile = relayProfile(match.provider.routing, ref);
      if (agent && !profile) continue;
      const instance = profile?.instanceId;
      const native =
        process.platform === "win32" &&
        agent === "codex" &&
        profile?.runtimeVersion === "0.180.0" &&
        isCodexRelayInstance(instance);
      bindings.unshift({
        profile: {
          ...common,
          id,
          ref,
          provider: match.provider.name,
          model: match.model,
          harness: native ? "codex" : "api",
          version: native
            ? relayWorkerVersion
            : agent && profile
              ? agent + "@" + profile.runtimeVersion + "/text-v1"
              : "chat-v1",
          ...(instance ? { agentInstanceId: instance } : {}),
          concurrency: 1,
        },
        adapter:
          native && instance
            ? textHarness({
                generate: (prompt, signal, bound) =>
                  providers.codexWorker(ref, instance, prompt, signal, bound),
              })
            : remoteHarness(providers, ref, instance),
      });
    }
    return bindings;
  }
  if (model && codex.generateCandidate && codex.identity?.version === "0.177.4")
    bindings.unshift({
      profile: {
        ...common,
        id: "codex",
        agentInstanceId: codex.providerInstanceId ?? "codex:unknown",
        provider: model.includes("/")
          ? model.split("/")[0] || "codex"
          : "codex",
        model,
        harness: "codex",
        version: codex.identity?.version,
      },
      adapter: textHarness({
        generate: (prompt, signal, bound) =>
          codex.generateCandidate!(prompt, model, signal, bound),
      }),
    });
  return bindings;
}
