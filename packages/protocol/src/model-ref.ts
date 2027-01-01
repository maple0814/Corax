export function isProviderId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id)
  );
}
export function isRemoteModel(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id.length <= 128 &&
    /^[\p{L}\p{N}_][\p{L}\p{N}_.:/@+~-]{0,127}$/u.test(id)
  );
}
export const cliAgents = [
  "codex",
  "claude-code",
  "gemini",
  "antigravity",
  "grok-build",
] as const;
// Protocol discovery and routable model references have independent admission.
export const agentRuntimes = [
  "codex",
  "claude-code",
  "gemini",
  "antigravity",
  "grok-build",
] as const;
export type AgentRuntime = (typeof agentRuntimes)[number];
export const runtimeNames: Record<AgentRuntime, string> = {
  codex: "Codex",
  "claude-code": "Claude Code",
  gemini: "Gemini CLI",
  antigravity: "Antigravity CLI",
  "grok-build": "Grok Build",
};
export type AcpDiscovery = {
  runtime: "antigravity" | "grok-build";
  status: "missing" | "unverified" | "initialized" | "session";
  modelCount?: number;
  version?: string;
};
export function isAcpDiscovery(value: unknown): value is AcpDiscovery {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !("runtime" in value) ||
    !("status" in value) ||
    (value.runtime !== "antigravity" && value.runtime !== "grok-build")
  )
    return false;
  const keys = Object.keys(value);
  if (value.status === "missing" || value.status === "unverified")
    return keys.length === 2;
  return (
    ((value.status === "initialized" && keys.length === 3) ||
      (value.status === "session" &&
        keys.length === 4 &&
        "modelCount" in value &&
        typeof value.modelCount === "number" &&
        Number.isSafeInteger(value.modelCount) &&
        value.modelCount > 0 &&
        value.modelCount <= 128)) &&
    "version" in value &&
    value.version === (value.runtime === "antigravity" ? "1.6.7" : "1.0.112")
  );
}
export const antigravityModel = "gemini-4-neon";
export function projectChatOnly(ref: string | undefined) {
  const agent = remoteAgent(ref);
  return agent === "antigravity" || agent === "grok-build";
}
export const grokModel = "grok-4.6";
export type CliAgent = (typeof cliAgents)[number];
export function isCliAgent(value: unknown): value is CliAgent {
  return cliAgents.some((agent) => agent === value);
}
// The model alphabet excludes '#'. Never infer a runtime from a legacy ref.
export function remoteModel(ref: string) {
  return ref.slice(44).split("#", 1)[0];
}
export function remoteAgent(ref: string | undefined) {
  if (!ref?.startsWith("remote:")) return;
  const agent = ref.slice(44).split("#")[1];
  return isCliAgent(agent) ? agent : undefined;
}
export function remoteRef(id: string, model: string, agent?: CliAgent) {
  return "remote:" + id + ":" + model + (agent ? "#" + agent : "");
}
export function isRemoteRef(x: unknown): x is string {
  return (
    typeof x === "string" &&
    x.startsWith("remote:") &&
    isProviderId(x.slice(7, 43)) &&
    x[43] === ":" &&
    isRemoteModel(remoteModel(x)) &&
    remoteRef(x.slice(7, 43), remoteModel(x), remoteAgent(x)) === x
  );
}
