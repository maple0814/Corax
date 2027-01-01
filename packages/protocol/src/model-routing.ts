import { antigravityModel, grokModel } from "./model-ref.js";
import { isAgentProfile, type AgentProfile } from "./workbench.js";
import {
  isIsolatedChat,
  canChooseChatPermission,
  isCodexRelayInstance,
} from "./chat-permission.js";
import {
  isRemoteModel,
  isProviderId,
  isCliAgent,
  remoteRef,
  remoteAgent,
  type CliAgent,
} from "./model-ref.js";
import { record } from "./plan.js";
import type { ProviderInfo, ProviderTransport } from "./providers.js";
export const checkStates = [
  "passed",
  "incompatible",
  "auth",
  "limited",
  "timeout",
  "network",
  "invalid",
  "cancelled",
  "unknown",
  "retired",
] as const;
export type CheckState = (typeof checkStates)[number];
export type ModelCheck = {
  model: string;
  requestId: string;
  status: CheckState;
  agents: CliAgent[];
};
export type ModelRouting = {
  version: 1;
  revision: string;
  available?: CliAgent[];
  /** Live, station-bound identity. Never stored with model checks. */
  codexProfile?: AgentProfile;
  claudeProfile?: AgentProfile;
  geminiProfile?: AgentProfile;
  antigravityProfile?: AgentProfile;
  grokProfile?: AgentProfile;
  source?: StationSource;
  checks: ModelCheck[];
};
export function relayProfile(
  routing: ModelRouting | undefined,
  ref: string | undefined,
) {
  switch (remoteAgent(ref)) {
    case "codex":
      return routing?.codexProfile;
    case "claude-code":
      return routing?.claudeProfile;
    case "gemini":
      return routing?.geminiProfile;
    case "antigravity":
      return routing?.antigravityProfile;
    case "grok-build":
      return routing?.grokProfile;
  }
}
export type RoutingCommand = {
  id: string;
  revision: string;
  version: 1;
  model: string;
  requestId: string;
  action: "check-model" | "remove-model" | "cancel-check";
};
export function isRoutingCommand(x: Record<string, unknown>): boolean {
  return (
    Object.keys(x).length === 7 &&
    x.version === 1 &&
    isProviderId(x.id) &&
    isProviderId(x.revision) &&
    isProviderId(x.requestId) &&
    isRemoteModel(x.model)
  );
}
export function probeAgents(transport?: ProviderTransport): CliAgent[] {
  switch (transport) {
    case "anthropic":
      return ["claude-code"];
    case "gemini":
      return ["gemini"];
    case "xai":
      return ["grok-build"];
    default:
      return ["codex", "claude-code"];
  }
}
export function isModelRouting(
  x: unknown,
  models: string[],
  transport?: ProviderTransport,
): x is ModelRouting {
  if (
    !record(x) ||
    x.version !== 1 ||
    !isProviderId(x.revision) ||
    Object.keys(x).length !==
      3 +
        Number(x.codexProfile !== undefined) +
        Number(x.claudeProfile !== undefined) +
        Number(x.geminiProfile !== undefined) +
        Number(x.antigravityProfile !== undefined) +
        Number(x.grokProfile !== undefined) +
        Number(x.available !== undefined) +
        Number(x.source !== undefined) ||
    !Array.isArray(x.checks) ||
    x.checks.length > 1000
  )
    return false;
  if (
    x.available !== undefined &&
    (!Array.isArray(x.available) ||
      x.available.length > 3 ||
      !x.available.every(isCliAgent) ||
      new Set(x.available).size !== x.available.length)
  )
    return false;
  const allowed = probeAgents(transport);
  if (transport === "gemini") allowed.push("antigravity");
  for (const [profile, runtime, agent] of [
    [x.codexProfile, "codex", "codex"],
    [x.claudeProfile, "claude", "claude-code"],
    [x.geminiProfile, "gemini", "gemini"],
    [x.antigravityProfile, "antigravity", "antigravity"],
    [x.grokProfile, "grok-build", "grok-build"],
  ] as const) {
    if (profile === undefined) continue;
    if (
      !isAgentProfile(profile) ||
      profile.runtime !== runtime ||
      (runtime === "codex" && !isCodexRelayInstance(profile.instanceId)) ||
      (!canChooseChatPermission(profile) && !isIsolatedChat(profile)) ||
      !allowed.includes(agent) ||
      !Array.isArray(x.available) ||
      !x.available.includes(agent)
    )
      return false;
  }
  const ids = new Set<string>();
  return x.checks.every((c) => {
    if (
      !record(c) ||
      Object.keys(c).length !== 4 ||
      !isRemoteModel(c.model) ||
      ids.has(c.model) ||
      !isProviderId(c.requestId) ||
      !checkStates.some((state) => state === c.status) ||
      !Array.isArray(c.agents) ||
      c.agents.length > 3 ||
      (c.agents.includes("antigravity") && c.model !== antigravityModel) ||
      (c.agents.includes("grok-build") && c.model !== grokModel) ||
      new Set(c.agents).size !== c.agents.length ||
      !c.agents.every((agent) => isCliAgent(agent) && allowed.includes(agent))
    )
      return false;
    ids.add(c.model);
    return (
      (c.status === "passed") === c.agents.length > 0 &&
      (c.status !== "passed" || models.includes(c.model))
    );
  });
}
export function providerTargets(
  p: ProviderInfo,
): { ref: string; model: string; agent?: CliAgent }[] {
  if (!p.routing)
    return p.models.map((model) => ({ ref: remoteRef(p.id, model), model }));
  const available = p.routing.available;
  return p.routing.checks.flatMap(({ model, agents, status }) =>
    status === "passed"
      ? agents
          .filter((a) => !available || available.includes(a))
          .map((agent) => ({
            model,
            agent,
            ref: remoteRef(p.id, model, agent),
          }))
      : [],
  );
}
export function hasTarget(p: ProviderInfo, ref: string | undefined) {
  return providerTargets(p).some((t) => t.ref === ref);
}

export type StationSource = {
  agent: CliAgent;
  name: string;
  baseUrl: string;
  model?: string;
  effort?: string;
};
