import { isManagedSettings, type ManagedSettings } from "./managed.js";
import { isAcpDiscovery, type AcpDiscovery } from "./model-ref.js";
import {
  isModelRouting,
  isRoutingCommand,
  hasTarget,
  type ModelRouting,
  type RoutingCommand,
  type StationSource,
} from "./model-routing.js";
import { isProviderId, isRemoteModel, isRemoteRef } from "./model-ref.js";
import { mainRef } from "./agent-routing.js";
import {
  isModelReasoningCapability,
  isModelSelection,
  isNativeModel,
  MAX_MODELS,
  type ModelReasoningCapability,
} from "./composer.js";
import { record, shortText } from "./plan.js";
import {
  isModelAgentId,
  isModelClassificationMap,
  type ModelAgentClassification,
} from "./model-agent.js";
export type { ModelAgentClassification } from "./model-agent.js";
export type ModelMeter = {
  catalogWindow?: number;
  manualWindow?: number;
  includeUsage?: boolean;
};
export function validWindow(value: unknown): value is number {
  return (
    Number.isSafeInteger(value) &&
    Number(value) > 0 &&
    Number(value) <= 1_000_000_000
  );
}
function validMeters(raw: unknown, models: string[]) {
  if (!record(raw)) return false;
  const available = new Set(models);
  return Object.entries(raw).every(
    ([id, x]) =>
      available.has(id) &&
      record(x) &&
      Object.keys(x).length > 0 &&
      Object.entries(x).every(([key, value]) =>
        key === "includeUsage"
          ? typeof value === "boolean"
          : (key === "catalogWindow" || key === "manualWindow") &&
            validWindow(value),
      ),
  );
}
function validReasoningEfforts(raw: unknown, models: string[]) {
  if (!record(raw)) return false;
  const available = new Set(models);
  return (
    Object.keys(raw).length <= MAX_MODELS &&
    Object.entries(raw).every(
      ([id, capability]) =>
        available.has(id) && isModelReasoningCapability(capability),
    )
  );
}
export type ProviderTransport = "anthropic" | "gemini" | "xai";
function validTransport(x: Record<string, unknown>) {
  return (
    !Object.hasOwn(x, "transport") ||
    x.transport === "anthropic" ||
    x.transport === "gemini" ||
    x.transport === "xai"
  );
}
export function supportsClaudeGateway(transport?: ProviderTransport) {
  return transport === undefined || transport === "anthropic";
}
export function modelConnection(
  settings: ProviderSettings | undefined,
  ref: string | undefined,
) {
  if (!isRemoteRef(ref)) return;
  return settings?.providers.find(
    (p) => p.id === ref.slice(7, 43) && hasTarget(p, ref),
  );
}
export type ProviderInfo = {
  routing?: ModelRouting;
  /** Omitted for legacy and custom Chat Completions connections. */
  transport?: ProviderTransport;
  meters?: Record<string, ModelMeter>;
  /** Explicitly configured Chat Completions reasoning support per model. */
  reasoningEfforts?: Record<string, ModelReasoningCapability>;
  id: string;
  name: string;
  baseUrl: string;
  models: string[];
  /** Per-model Agent classification; absent means legacy/unclassified data. */
  modelAgents?: Record<string, ModelAgentClassification>;
};
export type LocalProviderInfo = {
  id: "codex" | "claude-code" | "gemini";
  name: string;
  executable: string;
  version: string;
  models: string[];
  modelAgents?: Record<string, ModelAgentClassification>;
};
export type ProviderSettings = {
  managed?: ManagedSettings;
  providers: ProviderInfo[];
  // Absent on older Runners and in projects without an explicit choice.
  main?: string;
  /** New Codex conversations only. Revalidate against the live workspace catalog. */
  nativeModel?: string;
  plan: string;
  exec: string;
  pending: boolean;
  local?: LocalProviderInfo;
  /** All imported local Agent configuration sources. `local` is legacy Codex compatibility. */
  localProviders?: LocalProviderInfo[];
};
export type ProviderProbe = {
  models: string[];
};
export type ProviderDiscovery = {
  acp?: AcpDiscovery[];
  stations?: StationSource[];
  discoveryId: string;
  candidates: LocalProviderInfo[];
};
export type ProviderCommand = { type: "provider.manage" } & (
  | RoutingCommand
  | { action: "managed"; settings: ManagedSettings }
  | { action: "list" | "cleanup" | "discover-local" }
  | {
      action: "import-local";
      discoveryId: string;
      sources?: LocalProviderInfo["id"][];
    }
  | {
      action: "probe";
      transport?: ProviderTransport;
      mode: "test" | "models";
      baseUrl: string;
      key: string;
    }
  | {
      action: "save";
      source?: StationSource;
      transport?: ProviderTransport;
      name: string;
      baseUrl: string;
      key: string;
      id?: string;
    }
  | { action: "refresh" | "remove"; id: string }
  | { action: "main"; main: string; nativeModel?: string }
  | { action: "window"; id: string; model: string; window: number | null }
  | {
      action: "reasoning-efforts";
      id: string;
      model: string;
      capability: ModelReasoningCapability | null;
    }
  | {
      action: "classify";
      id: string;
      model: string;
      agentId: import("./model-agent.js").ModelAgentId;
    }
  | { action: "roles"; plan: string; exec: string }
);
export function providerUrl(raw: unknown): string | undefined {
  if (
    !shortText(raw, 512) ||
    /[?#\\\s\p{Cc}]/u.test(raw) ||
    !/^https?:\/\//i.test(raw)
  )
    return;
  try {
    const url = new URL(raw);
    if (
      url.username ||
      url.href.split("/")[2].includes("@") ||
      url.search ||
      url.hash ||
      !url.hostname ||
      (url.protocol !== "https:" &&
        !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
      return;
    return url.href.replace(/\/+$/, "");
  } catch {
    return;
  }
}
export function isProviderName(name: unknown): name is string {
  return (
    shortText(name, 28) && name === name.trim() && !/[\p{Cc}\p{Cf}]/u.test(name)
  );
}
export function isApiKey(x: unknown): x is string {
  return typeof x === "string" && /^[\x21-\x7e]{1,1024}$/.test(x);
}
export function isRole(x: unknown): x is string {
  return (
    x === "" ||
    (typeof x === "string" &&
      (x.startsWith("remote:") ? isRemoteRef(x) : isModelSelection({ id: x })))
  );
}
export function isProviderInfo(x: unknown): x is ProviderInfo {
  return (
    record(x) &&
    Object.keys(x).every((key) =>
      [
        "id",
        "name",
        "baseUrl",
        "transport",
        "models",
        "modelAgents",
        "routing",
        "meters",
        "reasoningEfforts",
      ].includes(key),
    ) &&
    validTransport(x) &&
    (x.transport !== "anthropic" || x.reasoningEfforts === undefined) &&
    isProviderId(x.id) &&
    isProviderName(x.name) &&
    typeof x.baseUrl === "string" &&
    providerUrl(x.baseUrl) === x.baseUrl &&
    Array.isArray(x.models) &&
    x.models.length > 0 &&
    x.models.length <= 1000 &&
    x.models.every(isRemoteModel) &&
    new Set(x.models).size === x.models.length &&
    (x.routing === undefined ||
      (isModelRouting(
        x.routing,
        x.models,
        x.transport as ProviderTransport | undefined,
      ) &&
        (x.routing.source === undefined ||
          (isStationSource(x.routing.source) &&
            x.routing.source.baseUrl === x.baseUrl)))) &&
    (x.meters === undefined || validMeters(x.meters, x.models)) &&
    (x.reasoningEfforts === undefined ||
      validReasoningEfforts(x.reasoningEfforts, x.models)) &&
    (x.modelAgents === undefined ||
      isModelClassificationMap(x.modelAgents, x.models))
  );
}
export function isProviderSettings(x: unknown): x is ProviderSettings {
  return (
    record(x) &&
    (!Object.hasOwn(x, "main") || mainRef(x.main)) &&
    (!Object.hasOwn(x, "managed") || isManagedSettings(x.managed)) &&
    (!Object.hasOwn(x, "nativeModel") ||
      (x.main === "codex" && isNativeModel(x.nativeModel))) &&
    typeof x.pending === "boolean" &&
    isRole(x.plan) &&
    isRole(x.exec) &&
    Array.isArray(x.providers) &&
    x.providers.length <= 12 &&
    x.providers.every(isProviderInfo) &&
    new Set(x.providers.map((p) => p.id)).size === x.providers.length &&
    (x.local === undefined || isLocalProviderInfo(x.local)) &&
    (x.localProviders === undefined ||
      (Array.isArray(x.localProviders) &&
        x.localProviders.length > 0 &&
        x.localProviders.length <= 8 &&
        x.localProviders.every(isLocalProviderInfo) &&
        new Set(x.localProviders.map((provider) => provider.id)).size ===
          x.localProviders.length)) &&
    Object.keys(x).every((key) =>
      [
        "main",
        "managed",
        "nativeModel",
        "plan",
        "exec",
        "pending",
        "providers",
        "local",
        "localProviders",
      ].includes(key),
    )
  );
}
export function isLocalProviderInfo(x: unknown): x is LocalProviderInfo {
  return (
    record(x) &&
    Object.keys(x).length === (Object.hasOwn(x, "modelAgents") ? 6 : 5) &&
    (x.id === "codex" || x.id === "claude-code" || x.id === "gemini") &&
    typeof x.name === "string" &&
    x.name.length > 0 &&
    x.name.length <= 64 &&
    typeof x.executable === "string" &&
    x.executable.length > 0 &&
    x.executable.length <= 4096 &&
    /^(?:\/|[a-zA-Z]:[\\/])/u.test(x.executable) &&
    !/[\p{Cc}\p{Cf}]/u.test(x.executable) &&
    typeof x.version === "string" &&
    x.version.length > 0 &&
    x.version.length <= 64 &&
    !/[\p{Cc}\p{Cf}]/u.test(x.version) &&
    Array.isArray(x.models) &&
    x.models.length > 0 &&
    x.models.length <= MAX_MODELS &&
    x.models.every(isNativeModel) &&
    new Set(x.models).size === x.models.length &&
    (x.modelAgents === undefined ||
      isModelClassificationMap(x.modelAgents, x.models, "native"))
  );
}
export function isStationSource(raw: unknown): raw is StationSource {
  return (
    record(raw) &&
    Object.keys(raw).every((k) =>
      ["agent", "name", "baseUrl", "model", "effort"].includes(k),
    ) &&
    (raw.agent === "codex" ||
      raw.agent === "claude-code" ||
      raw.agent === "gemini") &&
    isProviderName(raw.name) &&
    typeof raw.baseUrl === "string" &&
    providerUrl(raw.baseUrl) === raw.baseUrl &&
    (raw.model === undefined || isRemoteModel(raw.model)) &&
    (raw.effort === undefined ||
      (["low", "medium", "high", "xhigh", "minimal"].includes(
        String(raw.effort),
      ) &&
        typeof raw.effort === "string"))
  );
}
export function isProviderDiscovery(x: unknown): x is ProviderDiscovery {
  return (
    record(x) &&
    Object.keys(x).length ===
      2 + Number(x.stations !== undefined) + Number(x.acp !== undefined) &&
    (x.acp === undefined ||
      (Array.isArray(x.acp) &&
        x.acp.length <= 2 &&
        x.acp.every(isAcpDiscovery) &&
        new Set(x.acp.map((a) => a.runtime)).size === x.acp.length)) &&
    (x.stations === undefined ||
      (Array.isArray(x.stations) &&
        x.stations.length <= 24 &&
        x.stations.every(isStationSource))) &&
    typeof x.discoveryId === "string" &&
    /^[a-f0-9-]{36}$/u.test(x.discoveryId) &&
    Array.isArray(x.candidates) &&
    x.candidates.length <= 8 &&
    x.candidates.every(isLocalProviderInfo) &&
    new Set(x.candidates.map((item) => item.id)).size === x.candidates.length
  );
}
export function isProviderProbe(x: unknown): x is ProviderProbe {
  return (
    record(x) &&
    Object.keys(x).length === 1 &&
    Array.isArray(x.models) &&
    x.models.length > 0 &&
    x.models.length <= 1000 &&
    x.models.every(isRemoteModel) &&
    new Set(x.models).size === x.models.length
  );
}
export function isProviderCommand(x: unknown): x is ProviderCommand {
  if (!record(x) || x.type !== "provider.manage") return false;
  const n = Object.keys(x).length;
  switch (x.action) {
    case "check-model":
    case "cancel-check":
    case "remove-model":
      return isRoutingCommand(x);
    case "cleanup":
    case "list":
      return n === 2;
    case "discover-local":
      return n === 2;
    case "import-local":
      return (
        (Object.hasOwn(x, "sources")
          ? n === 4 &&
            Array.isArray(x.sources) &&
            x.sources.length > 0 &&
            x.sources.length <= 3 &&
            x.sources.every(
              (id) => id === "codex" || id === "claude-code" || id === "gemini",
            ) &&
            new Set(x.sources).size === x.sources.length
          : n === 3) &&
        typeof x.discoveryId === "string" &&
        /^[a-f0-9-]{36}$/u.test(x.discoveryId)
      );
    case "probe":
      return (
        validTransport(x) &&
        n === (Object.hasOwn(x, "transport") ? 6 : 5) &&
        (x.mode === "test" || x.mode === "models") &&
        !!providerUrl(x.baseUrl) &&
        isApiKey(x.key)
      );
    case "refresh":
    case "remove":
      return n === 3 && isProviderId(x.id);
    case "main":
      return (
        mainRef(x.main) &&
        (Object.hasOwn(x, "nativeModel")
          ? n === 4 && x.main === "codex" && isNativeModel(x.nativeModel)
          : n === 3)
      );
    case "window":
      return (
        n === 5 &&
        isProviderId(x.id) &&
        isRemoteModel(x.model) &&
        (x.window === null || validWindow(x.window))
      );
    case "reasoning-efforts":
      return (
        n === 5 &&
        isProviderId(x.id) &&
        isRemoteModel(x.model) &&
        (x.capability === null || isModelReasoningCapability(x.capability))
      );
    case "classify":
      return (
        n === 5 &&
        isProviderId(x.id) &&
        isRemoteModel(x.model) &&
        isModelAgentId(x.agentId)
      );
    case "managed":
      return n === 3 && isManagedSettings(x.settings);
    case "roles":
      return n === 4 && isRole(x.plan) && isRole(x.exec);
    case "save":
      return (
        validTransport(x) &&
        n ===
          (x.id === undefined ? 5 : 6) +
            Number(x.source !== undefined) +
            Number(Object.hasOwn(x, "transport")) &&
        (x.id === undefined || isProviderId(x.id)) &&
        (x.source === undefined ||
          (isStationSource(x.source) &&
            x.source.baseUrl === providerUrl(x.baseUrl))) &&
        isProviderName(x.name) &&
        !!providerUrl(x.baseUrl) &&
        (isApiKey(x.key) || (x.id !== undefined && x.key === ""))
      );
    default:
      return false;
  }
}
