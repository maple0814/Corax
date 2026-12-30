import {
  remoteRef,
  type ModelAgentId,
  type ProviderSettings,
} from "@corax/protocol";
import { agentForModelRef } from "../providers/agent-identity.js";
import { providerLabel } from "../providers/model-label.js";
export type DefaultChoice = {
  id: string;
  model: string;
  source: string;
  agent: ModelAgentId;
  providerId?: string;
};
export function choices(settings: ProviderSettings): DefaultChoice[] {
  const codex =
    settings.localProviders?.find((p) => p.id === "codex") ?? settings.local;
  const native: DefaultChoice[] =
    codex?.models.map((model) => ({
      id: model,
      model,
      source: codex.name,
      agent: "codex",
    })) ?? [];
  return native.concat(
    settings.providers.flatMap((provider) => {
      const source = providerLabel(provider, settings);
      return provider.models.map((model) => {
        const id = remoteRef(provider.id, model);
        return {
          id,
          model,
          source,
          agent: agentForModelRef(id, settings),
          providerId: provider.id,
        };
      });
    }),
  );
}
export function defaultLabel(settings: ProviderSettings) {
  const id = settings.main === "codex" ? settings.nativeModel : settings.main;
  if (!id) return;
  const model = choices(settings).find((entry) => entry.id === id);
  return model && model.source + " · " + model.model;
}
