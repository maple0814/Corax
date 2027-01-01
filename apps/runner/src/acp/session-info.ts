import { isRemoteModel, record } from "@corax/protocol";

export function sessionModels(session: Record<string, unknown>) {
  const models = session.models;
  if (
    !record(models) ||
    !Array.isArray(models.availableModels) ||
    !models.availableModels.length ||
    models.availableModels.length > 128 ||
    !isRemoteModel(models.currentModelId)
  )
    return;
  const identifiers = new Set<string>();
  for (const item of models.availableModels) {
    if (
      !record(item) ||
      !isRemoteModel(item.modelId) ||
      identifiers.has(item.modelId)
    )
      return;
    identifiers.add(item.modelId);
  }
  if (!identifiers.has(models.currentModelId)) return;
  if (session.modes !== undefined) {
    const modes = session.modes;
    if (
      !record(modes) ||
      !Array.isArray(modes.availableModes) ||
      !isRemoteModel(modes.currentModeId) ||
      modes.availableModes.length > 32
    )
      return;
    const ids = new Set<string>();
    for (const mode of modes.availableModes) {
      if (!record(mode) || !isRemoteModel(mode.id) || ids.has(mode.id)) return;
      ids.add(mode.id);
    }
    if (!ids.has(modes.currentModeId)) return;
  }
  return { current: models.currentModelId, count: identifiers.size };
}
