import type {
  ModelOption,
  ModelSelection,
  ProviderSettings,
} from "@corax/protocol";

// Preserve a missing native ID so the existing unavailable guard blocks a silent fallback.
export function newConversationModel(
  settings: Pick<ProviderSettings, "main" | "nativeModel"> | undefined,
  models: readonly ModelOption[],
  sessionId?: string,
) {
  const id = settings?.nativeModel;
  if (sessionId || settings?.main !== "codex" || !id) return;
  const option = models.find((model) => model.id === id);
  return option ? pickerSelection(option) : { id };
}
export function pickerSelection(
  model: ModelOption,
  displayed?: ModelSelection,
): ModelSelection {
  const previous = displayed?.id === model.id ? displayed : undefined;
  const effort =
    previous?.effort && model.efforts.includes(previous.effort)
      ? previous.effort
      : model.defaultEffort;
  const tier = previous?.serviceTier;
  const serviceTier =
    tier === "default" ||
    model.serviceTiers?.some((option) => option.id === tier)
      ? tier
      : (model.defaultServiceTier ?? "default");
  return {
    id: model.id,
    ...(effort ? { effort } : {}),
    ...(model.serviceTiers?.length ? { serviceTier } : {}),
  };
}

// A remote main agent is already the selected model, even when the user has
// not opened the picker in this draft. Resolve that model's configured default
// for display and send while keeping remote speed tiers out of this contract.
export function remoteModelSelection(
  models: readonly ModelOption[],
  id: string,
  displayed?: ModelSelection,
): ModelSelection | undefined {
  const model = models.find((entry) => entry.id === id);
  if (!model) return undefined;
  const selection = pickerSelection(model, displayed);
  return {
    id: selection.id,
    ...(selection.effort ? { effort: selection.effort } : {}),
  };
}
