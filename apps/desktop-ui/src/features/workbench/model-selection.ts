import type { ModelOption, ModelSelection } from "@corax/protocol";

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
