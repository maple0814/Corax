import {
  isModelOption,
  isNativeModel,
  isReasoningLevel,
  MAX_MODELS,
  type ModelOption,
} from "@corax/protocol";
import { isRecord } from "./rpc.js";

export { isNativeModel };

// Only public, selectable fields cross the adapter boundary.
export function decodeModels(data: unknown): ModelOption[] {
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
      name: item.displayName,
      efforts,
      isDefault: item.isDefault === true,
      ...(efforts.length ? { defaultEffort: item.defaultReasoningEffort } : {}),
    };
    if (isModelOption(model)) models.set(model.id, model);
  }
  return [...models.values()];
}
