import { isRemoteRef } from "./model-ref.js";

const levels = [
  "none",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
  "ultra",
] as const;
export type ReasoningLevel = (typeof levels)[number];
export type ModelSelection = {
  id: string;
  effort?: ReasoningLevel;
  serviceTier?: string;
};
export type ModelReasoningCapability = {
  efforts: ReasoningLevel[];
  defaultEffort?: ReasoningLevel;
};
export type ModelServiceTier = {
  id: string;
  name: string;
  description: string;
};
export const MAX_SERVICE_TIERS = 16;
export type ModelOption = {
  images?: true;
  id: string;
  name: string;
  efforts: ReasoningLevel[];
  defaultEffort?: ReasoningLevel;
  serviceTiers?: ModelServiceTier[];
  defaultServiceTier?: string;
  isDefault: boolean;
};
export const MAX_MODELS = 100;

export function isReasoningLevel(value: unknown): value is ReasoningLevel {
  return levels.some((level) => level === value);
}

export function isModelReasoningCapability(
  value: unknown,
): value is ModelReasoningCapability {
  return (
    !!value &&
    typeof value === "object" &&
    "efforts" in value &&
    Array.isArray(value.efforts) &&
    value.efforts.length > 0 &&
    value.efforts.length <= levels.length &&
    value.efforts.every(isReasoningLevel) &&
    new Set(value.efforts).size === value.efforts.length &&
    (!("defaultEffort" in value) ||
      (isReasoningLevel(value.defaultEffort) &&
        value.efforts.includes(value.defaultEffort))) &&
    Object.keys(value).every(
      (key) => key === "efforts" || key === "defaultEffort",
    )
  );
}

// Native model labels must never select an API adapter or a remote memory owner.
export function isNativeModel(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[a-zA-Z0-9_./:[\]-]{1,128}$/.test(value) &&
    !value.startsWith("remote:") &&
    value !== "api:deepseek"
  );
}

export function selectableModel(
  models: readonly ModelOption[],
  selection: ModelSelection,
) {
  return models.some(
    (model) =>
      model.id === selection.id &&
      (selection.effort === undefined
        ? isRemoteRef(selection.id) || !model.efforts.length
        : model.efforts.includes(selection.effort)) &&
      (selection.serviceTier === undefined ||
        (!!model.serviceTiers?.length &&
          (selection.serviceTier === "default" ||
            model.serviceTiers.some(
              (tier) => tier.id === selection.serviceTier,
            )))),
  );
}

export function isServiceTierId(value: unknown): value is string {
  return (
    typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value)
  );
}

export function isModelServiceTier(value: unknown): value is ModelServiceTier {
  return (
    !!value &&
    typeof value === "object" &&
    "id" in value &&
    isServiceTierId(value.id) &&
    value.id !== "default" &&
    "name" in value &&
    isLabel(value.name) &&
    "description" in value &&
    typeof value.description === "string" &&
    value.description.length <= 512 &&
    !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value.description)
  );
}

function validTiers(value: object) {
  if (!("serviceTiers" in value)) return !("defaultServiceTier" in value);
  const tiers = value.serviceTiers;
  return (
    Array.isArray(tiers) &&
    tiers.length <= MAX_SERVICE_TIERS &&
    tiers.every(isModelServiceTier) &&
    new Set(tiers.map((tier) => tier.id)).size === tiers.length &&
    (!("defaultServiceTier" in value) ||
      tiers.some((tier) => tier.id === value.defaultServiceTier))
  );
}

function isLabel(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value &&
    !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(value)
  );
}

export function isModelSelection(value: unknown): value is ModelSelection {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    (isLabel(value.id) || isRemoteRef(value.id)) &&
    (!("effort" in value) || isReasoningLevel(value.effort)) &&
    (!("serviceTier" in value) || isServiceTierId(value.serviceTier)) &&
    Object.keys(value).every(
      (key) => key === "id" || key === "effort" || key === "serviceTier",
    )
  );
}

export function isModelOption(value: unknown): value is ModelOption {
  if (
    !value ||
    typeof value !== "object" ||
    !("id" in value) ||
    !isLabel(value.id) ||
    !("name" in value) ||
    !isLabel(value.name) ||
    !("efforts" in value) ||
    !Array.isArray(value.efforts)
  )
    return false;
  const { efforts } = value;
  return (
    (!("images" in value) || value.images === true) &&
    validTiers(value) &&
    efforts.length <= levels.length &&
    efforts.every(isReasoningLevel) &&
    new Set(efforts).size === efforts.length &&
    "isDefault" in value &&
    typeof value.isDefault === "boolean" &&
    (efforts.length === 0
      ? !("defaultEffort" in value)
      : "defaultEffort" in value &&
        isReasoningLevel(value.defaultEffort) &&
        efforts.includes(value.defaultEffort))
  );
}

export function isModelCatalog(value: unknown): value is ModelOption[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= MAX_MODELS &&
    value.every(isModelOption) &&
    new Set(value.map((item) => item.id)).size === value.length
  );
}

export function isGitBranch(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 256 &&
    !/[\s\p{Cc}\p{Cf}~^:?*\x5b\\\uFFFD]/u.test(value) &&
    !value.includes("..") &&
    !value.includes("@{") &&
    !value.endsWith(".") &&
    value
      .split("/")
      .every(
        (part) => !!part && !part.startsWith(".") && !part.endsWith(".lock"),
      )
  );
}
