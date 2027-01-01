import {
  remoteAgent,
  classifyModelAgent,
  type AgentProfile,
  type ModelAgentId,
  type ProviderSettings,
} from "@corax/protocol";

export type AgentMarkKind =
  | "codex"
  | "claude"
  | "deepseek"
  | "glm"
  | "openai"
  | "qwen"
  | "gemini"
  | "antigravity"
  | "mistral"
  | "grok"
  | "kimi"
  | "doubao"
  | "llama"
  | "minimax"
  | "api"
  | "unknown";

export type AgentIdentity = {
  kind: AgentMarkKind;
  label: string;
};

export type AgentIdentityLabels = {
  codex: string;
  claude: string;
  api: string;
  unknown: string;
};

export function markForRuntime(
  runtime: AgentProfile["runtime"],
): AgentMarkKind {
  if (runtime === "antigravity" || runtime === "gemini") return runtime;
  if (runtime === "codex") return "codex";
  if (runtime === "grok-build") return "grok";
  if (runtime === "claude") return "claude";
  return "api";
}

export function markForProvider(name: string): AgentMarkKind {
  const value = name
    .normalize("NFKC")
    .trim()
    .replace(/\s+/gu, "")
    .toLowerCase();
  if (value === "deepseek") return "deepseek";
  if (
    value === "glm" ||
    value === "zhipu" ||
    value === "zhipuai" ||
    value === "智谱" ||
    value === "智谱ai" ||
    value === "z.ai"
  )
    return "glm";
  return "api";
}

export function markForAgent(
  agent: ModelAgentId | "grok-build" | "antigravity",
): AgentMarkKind {
  if (agent === "codex") return "codex";
  if (agent === "claude-code") return "claude";
  if (agent === "deepseek") return "deepseek";
  if (agent === "kimi") return "kimi";
  if (agent === "glm") return "glm";
  if (agent === "gemini" || agent === "antigravity") return agent;
  if (agent === "grok" || agent === "grok-build") return "grok";
  if (agent === "qwen") return "qwen";
  return "unknown";
}

export function markForModelRef(
  ref: string,
  settings?: ProviderSettings,
): AgentMarkKind {
  const runtime = remoteAgent(ref);
  if (runtime) return markForAgent(runtime);
  if (ref === "api:deepseek") return "deepseek";
  if (ref.startsWith("remote:")) {
    const connectionId =
      ref.length > 44 && ref[43] === ":" ? ref.slice(7, 43) : "";
    const provider = settings?.providers.find(
      (item) => item.id === connectionId,
    );
    if (!provider) return "unknown";
    const classification = provider.modelAgents?.[ref.slice(44)];
    if (classification) return markForAgent(classification.agentId);
    return markForProvider(provider.name);
  }
  if (ref.startsWith("api:")) return "unknown";
  return "codex";
}

export function agentForModelRef(
  ref: string,
  settings?: ProviderSettings,
): ModelAgentId {
  const runtime = remoteAgent(ref);
  if (runtime === "antigravity") return "gemini";
  if (runtime) return runtime === "grok-build" ? "grok" : runtime;
  if (!ref.startsWith("remote:"))
    return ref.startsWith("api:") ? "unknown" : "codex";
  const provider = settings?.providers.find((item) =>
    ref.startsWith(`remote:${item.id}:`),
  );
  if (!provider) return "unknown";
  const modelId = ref.slice(44);
  return (
    provider.modelAgents?.[modelId]?.agentId ??
    classifyModelAgent(modelId).agentId
  );
}

export function identityForTurn(
  turnId: string | undefined,
  instances: readonly {
    role: "main" | "delegated" | "child" | "local" | "reporter";
    turn?: string;
    recipient?:
      | { source: "native"; model: string; effort?: string }
      | {
          source: "api";
          model: string;
          connectionId: string;
          agent?: import("@corax/protocol").CliAgent;
          stationName?: string;
        }
      | { source: "compact" };
    connectionId?: string;
    api?: boolean;
  }[],
  settings: ProviderSettings | undefined,
  labels: AgentIdentityLabels,
): AgentIdentity {
  const matches = turnId
    ? instances.filter(
        (candidate) => candidate.role === "main" && candidate.turn === turnId,
      )
    : [];
  return identityForInstance(
    matches.length === 1 ? matches[0] : undefined,
    settings,
    labels,
  );
}

export function identityForInstance(
  instance:
    | {
        nativeReceipt?: unknown;
        fact?: { harness?: string };
        recipient?:
          | { source: "native"; model: string; effort?: string }
          | {
              source: "api";
              model: string;
              connectionId: string;
              stationName?: string;
              agent?: import("@corax/protocol").CliAgent;
            }
          | { source: "compact" };
        connectionId?: string;
        api?: boolean;
      }
    | undefined,
  settings: ProviderSettings | undefined,
  labels: AgentIdentityLabels,
): AgentIdentity {
  if (
    instance?.recipient?.source === "native" ||
    (instance?.fact?.harness === "codex" &&
      instance.recipient?.source !== "api") ||
    (instance?.nativeReceipt !== undefined && !instance.api)
  )
    return { kind: "codex", label: labels.codex };
  if (
    instance?.fact?.harness === "claude" ||
    instance?.fact?.harness === "claude-code"
  )
    return { kind: "claude", label: labels.claude };

  if (
    instance?.recipient?.source === "api" &&
    instance.recipient.agent &&
    instance.recipient.stationName
  )
    return {
      kind: markForAgent(instance.recipient.agent),
      label: instance.recipient.stationName,
    };
  const connectionId =
    instance?.recipient?.source === "api"
      ? instance.recipient.connectionId
      : instance?.api
        ? instance.connectionId
        : undefined;
  if (connectionId) {
    const provider = settings?.providers.find(
      (item) => item.id === connectionId,
    );
    return provider
      ? { kind: markForProvider(provider.name), label: provider.name }
      : { kind: "api", label: labels.api };
  }
  return { kind: "unknown", label: labels.unknown };
}
