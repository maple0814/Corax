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
export type ModelSelection = { id: string; effort?: ReasoningLevel };
export type ModelOption = {
  id: string;
  name: string;
  efforts: ReasoningLevel[];
  defaultEffort?: ReasoningLevel;
  isDefault: boolean;
};
export const MAX_MODELS = 100;

export function isReasoningLevel(value: unknown): value is ReasoningLevel {
  return levels.some((level) => level === value);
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
        ? !model.efforts.length
        : model.efforts.includes(selection.effort)),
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
    isLabel(value.id) &&
    (!("effort" in value) || isReasoningLevel(value.effort)) &&
    Object.keys(value).every((key) => key === "id" || key === "effort")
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
