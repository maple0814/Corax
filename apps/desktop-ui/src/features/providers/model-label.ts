import {
  runtimeNames,
  remoteAgent,
  remoteModel,
  providerTargets,
  type ProviderInfo,
  type ProviderSettings,
} from "@corax/protocol";

// Compare what desktop controls display. Never normalize a routing identity.
export function displayKey(name: string) {
  return name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function providerLabel(
  provider: ProviderInfo,
  settings: ProviderSettings,
) {
  const key = displayKey(provider.name);
  const others = settings.providers.filter(
    (p) => p.id !== provider.id && displayKey(p.name) === key,
  );
  if (!others.length) return provider.name;
  // Put the distinguishing part before the potentially ellipsized name.
  const reserved = new Set(settings.providers.map((p) => displayKey(p.name)));
  for (let length = 4; length < provider.id.length; length++) {
    const prefix = provider.id.slice(0, length);
    if (prefix.endsWith("-") || others.some((p) => p.id.startsWith(prefix)))
      continue;
    const label = `[${prefix}] ${provider.name}`;
    if (!reserved.has(displayKey(label))) return label;
  }
  return `[${provider.id}] ${provider.name}`;
}

export function apiModelLabel(connection: string, model: string) {
  return `API · ${connection} · ${model}`;
}

export function routeModelLabel(ref: string) {
  const agent = remoteAgent(ref);
  return agent === "antigravity" || agent === "gemini"
    ? runtimeNames[agent] + " · " + remoteModel(ref)
    : remoteModel(ref);
}
export function apiModels(settings?: ProviderSettings) {
  if (!settings) return [];
  return settings.providers.flatMap((provider) => {
    const name = providerLabel(provider, settings);
    return providerTargets(provider).map(({ model, agent, ref }) => ({
      value: ref,
      name: agent
        ? routeModelLabel(ref) + " · " + name
        : apiModelLabel(name, model),
    }));
  });
}
