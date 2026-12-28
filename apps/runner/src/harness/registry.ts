import type { CodexAppServerPort } from "../codex/app-server.js";
import type { Providers } from "../providers/service.js";
import type { Binding } from "./worker.js";
import { deepSeek, remoteHarness, textHarness } from "./text.js";
import { rootIdentity } from "../workspace/approved-files.js";
export function registry(
  root: string,
  codex: CodexAppServerPort,
  model: string,
  providers?: Providers,
  additional?: string,
): Binding[] {
  const common = {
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
      if (match && providers)
        bindings.unshift({
          profile: {
            ...common,
            id,
            ref,
            provider: match.provider.name,
            model: match.model,
            harness: "api",
            version: "chat-v1",
            concurrency: 1,
          },
          adapter: remoteHarness(providers, ref),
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
  const key = process.env.DEEPSEEK_API_KEY?.trim();
  if (key)
    bindings.push({
      profile: {
        ...common,
        id: "deepseek",
        provider: "deepseek",
        model: "deepseek-v4-pro",
        harness: "api",
        version: "v1",
        concurrency: 1,
      },
      adapter: textHarness(deepSeek(key, "deepseek-v4-pro")),
    });
  return bindings;
}
