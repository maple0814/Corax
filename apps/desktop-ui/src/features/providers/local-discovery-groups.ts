import {
  classifyModelAgent,
  type ModelAgentId,
  type ProviderDiscovery,
} from "@corax/protocol";

export function groupsFor(discovery: ProviderDiscovery) {
  const groups = new Map<ModelAgentId, Map<string, Set<string>>>([
    ["codex", new Map()],
    ["claude-code", new Map()],
  ]);
  for (const candidate of discovery.candidates)
    for (const id of candidate.models) {
      const agent =
        candidate.modelAgents?.[id]?.agentId ?? classifyModelAgent(id).agentId;
      const items = groups.get(agent) ?? new Map<string, Set<string>>();
      const sources = items.get(id) ?? new Set<string>();
      sources.add(candidate.name);
      items.set(id, sources);
      groups.set(agent, items);
    }
  return [...groups].map(
    ([agent, models]) =>
      [
        agent,
        [...models].map(([id, sources]) => ({
          id,
          source: [...sources].join(" · "),
        })),
      ] as const,
  );
}
