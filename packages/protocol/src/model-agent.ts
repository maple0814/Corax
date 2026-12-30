import { isRemoteModel } from "./model-ref.js";
import { isNativeModel } from "./composer.js";

/** The display/routing family selected for a model. It is independent of Provider. */
export type ModelAgentId =
  | "codex"
  | "claude-code"
  | "deepseek"
  | "kimi"
  | "glm"
  | "gemini"
  | "grok"
  | "qwen"
  | "unknown";

export type ModelClassificationSource =
  "user" | "provider-rule" | "system-rule" | "runtime";

export type ModelClassificationStatus = "confirmed" | "suggested" | "unknown";

export type ModelAgentClassification = {
  agentId: ModelAgentId;
  source: ModelClassificationSource;
  status: ModelClassificationStatus;
  ruleId?: string;
};

type ModelRule = {
  id: string;
  agentId: Exclude<ModelAgentId, "unknown">;
  keywords: readonly string[];
};

const systemRules: readonly ModelRule[] = [
  {
    id: "codex-keywords",
    agentId: "codex",
    keywords: ["gpt", "sol", "astra"],
  },
  {
    id: "claude-code-keywords",
    agentId: "claude-code",
    keywords: ["claude", "sonnet", "opus"],
  },
  {
    id: "deepseek-keyword",
    agentId: "deepseek",
    keywords: ["deepseek"],
  },
  {
    id: "kimi-keyword",
    agentId: "kimi",
    keywords: ["kimi"],
  },
  {
    id: "glm-keyword",
    agentId: "glm",
    keywords: ["glm"],
  },
  {
    id: "gemini-keyword",
    agentId: "gemini",
    keywords: ["gemini", "genimi"],
  },
  {
    id: "grok-keyword",
    agentId: "grok",
    keywords: ["grok", "gork"],
  },
  {
    id: "qwen-keyword",
    agentId: "qwen",
    keywords: ["qwen"],
  },
];

function normalizedModelId(modelId: string) {
  return modelId.normalize("NFKC").trim().toLowerCase();
}

/**
 * Classify a model by its ID only. A model name is a suggestion, never proof
 * of runtime capabilities, so unmatched IDs remain explicitly unknown.
 */
export function classifyModelAgent(modelId: string): ModelAgentClassification {
  const normalized = normalizedModelId(modelId);
  const rule = systemRules.find((candidate) =>
    candidate.keywords.some((keyword) => normalized.includes(keyword)),
  );
  return rule
    ? {
        agentId: rule.agentId,
        source: "system-rule",
        status: "suggested",
        ruleId: rule.id,
      }
    : { agentId: "unknown", source: "system-rule", status: "unknown" };
}

export function isModelAgentId(value: unknown): value is ModelAgentId {
  return (
    value === "codex" ||
    value === "claude-code" ||
    value === "deepseek" ||
    value === "kimi" ||
    value === "glm" ||
    value === "gemini" ||
    value === "grok" ||
    value === "qwen" ||
    value === "unknown"
  );
}

export function isModelClassificationSource(
  value: unknown,
): value is ModelClassificationSource {
  return (
    value === "user" ||
    value === "provider-rule" ||
    value === "system-rule" ||
    value === "runtime"
  );
}

export function isModelClassificationStatus(
  value: unknown,
): value is ModelClassificationStatus {
  return value === "confirmed" || value === "suggested" || value === "unknown";
}

export function isModelAgentClassification(
  value: unknown,
): value is ModelAgentClassification {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  const keys = Object.keys(candidate);
  return (
    keys.length === (Object.hasOwn(candidate, "ruleId") ? 4 : 3) &&
    isModelAgentId(candidate.agentId) &&
    isModelClassificationSource(candidate.source) &&
    isModelClassificationStatus(candidate.status) &&
    (candidate.ruleId === undefined ||
      (typeof candidate.ruleId === "string" &&
        candidate.ruleId.length > 0 &&
        candidate.ruleId.length <= 64 &&
        /^[a-z0-9][a-z0-9._:-]*$/u.test(candidate.ruleId)))
  );
}

export function isModelClassificationMap(
  value: unknown,
  models?: readonly string[],
  catalog: "remote" | "native" = "remote",
): value is Record<string, ModelAgentClassification> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entries = Object.entries(value);
  if (entries.length > 1000) return false;
  const allowed = models ? new Set(models) : undefined;
  const validId = catalog === "native" ? isNativeModel : isRemoteModel;
  return entries.every(
    ([modelId, classification]) =>
      validId(modelId) &&
      (!allowed || allowed.has(modelId)) &&
      isModelAgentClassification(classification),
  );
}
