import {
  isModelOption,
  isModelServiceTier,
  MAX_SERVICE_TIERS,
  isNativeModel,
  isReasoningLevel,
  MAX_MODELS,
  type ModelOption,
} from "@corax/protocol";
import { isRecord } from "./rpc.js";

export { isNativeModel };

function modelTiers(item: Record<string, unknown>) {
  const catalog = item.serviceTiers;
  const legacy =
    catalog === undefined || (Array.isArray(catalog) && !catalog.length);
  const raw = legacy ? item.additionalSpeedTiers : catalog;
  if (!Array.isArray(raw) || raw.length > MAX_SERVICE_TIERS) return {};
  const tiers = new Map<
    string,
    NonNullable<ModelOption["serviceTiers"]>[number]
  >();
  for (const entry of raw) {
    const tier = legacy
      ? { id: entry, name: entry === "fast" ? "Fast" : entry, description: "" }
      : entry;
    if (isModelServiceTier(tier))
      tiers.set(tier.id, {
        id: tier.id,
        name: tier.name,
        description: tier.description,
      });
  }
  if (!tiers.size) return {};
  return {
    serviceTiers: [...tiers.values()],
    ...(typeof item.defaultServiceTier === "string" &&
    tiers.has(item.defaultServiceTier)
      ? { defaultServiceTier: item.defaultServiceTier }
      : {}),
  };
}

// Only public, selectable fields cross the adapter boundary.
export function decodeModels(
  data: unknown,
  serviceTiersSupported: boolean,
): ModelOption[] {
  if (!Array.isArray(data) || data.length > MAX_MODELS) return [];
  const models = new Map<string, ModelOption>();
  for (const item of data) {
    if (
      !isRecord(item) ||
      !isNativeModel(item.model) ||
      item.hidden === true ||
      !Array.isArray(item.supportedReasoningEfforts) ||
      item.supportedReasoningEfforts.length > 16
    )
      continue;
    const efforts = item.supportedReasoningEfforts
      .map((entry) => (isRecord(entry) ? entry.reasoningEffort : undefined))
      .filter(isReasoningLevel);
    if (item.supportedReasoningEfforts.length && !efforts.length) continue;
    const model = {
      id: item.model,
      ...(serviceTiersSupported &&
      Array.isArray(item.inputModalities) &&
      item.inputModalities.includes("image")
        ? { images: true as const }
        : {}),
      name: item.displayName,
      efforts,
      isDefault: item.isDefault === true,
      ...(serviceTiersSupported ? modelTiers(item) : {}),
      ...(efforts.length ? { defaultEffort: item.defaultReasoningEffort } : {}),
    };
    if (isModelOption(model)) models.set(model.id, model);
  }
  return [...models.values()];
}
