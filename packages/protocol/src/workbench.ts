// The workbench contract evolves independently of the v1 event journal.
export const MAX_TURN_APPROVALS = 512;
export const workbenchCapabilities = [
  "history",
  "resume",
  "fork",
  "plan",
  "review",
  "compact",
  "readOnly",
  "workspaceWrite",
  "chatPermissions",
  "stream",
  "queue",
  "steer",
  "interrupt",
  "tools",
  "usage",
  "compression",
  "children",
  "approvals",
  "skills",
  "mcp",
  "delegate",
  "reporter",
] as const;
export type WorkbenchCapability = (typeof workbenchCapabilities)[number];
export type AgentProfile = {
  version: 1;
  instanceId: string;
  runtime: "codex" | "api" | "claude" | "gemini" | "antigravity" | "grok-build";
  runtimeVersion: string;
  capabilities: WorkbenchCapability[];
};
export type BindingState =
  | "unbound"
  | "active"
  | "detached"
  | "resuming"
  | "busy"
  | "invalid"
  | "unknown";
export type AgentBinding = {
  version: 1;
  conversationId: string;
  instanceId: string;
  generation: number;
  nativeId: string;
  state: BindingState;
  persistence: "legacy" | "temporary" | "persistent";
  head?: string;
};
export type WorkbenchError =
  | "session_scope_mismatch"
  | "native_busy"
  | "native_unknown"
  | "native_invalid"
  | "native_diverged"
  | "capability_unavailable"
  | "reporter_unavailable"
  | "approval_expired"
  | "event_replay_incomplete"
  | "evidence_stale"
  | "binding_changed"
  | "rebuild_required"
  | "rebuild_native_first"
  | "rebuild_rejected"
  | "rebuild_uncertain";
export type WorkbenchCommand = { type: "agent.profile" };
function record(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function id(v: unknown): v is string {
  return typeof v === "string" && /^[a-zA-Z0-9_.:-]{1,128}$/.test(v);
}
export function isAgentProfile(v: unknown): v is AgentProfile {
  if (
    !record(v) ||
    v.version !== 1 ||
    Object.keys(v).length !== 5 ||
    !id(v.instanceId) ||
    (v.runtime !== "codex" &&
      v.runtime !== "api" &&
      v.runtime !== "claude" &&
      v.runtime !== "gemini" &&
      v.runtime !== "antigravity" &&
      v.runtime !== "grok-build") ||
    !id(v.runtimeVersion) ||
    !Array.isArray(v.capabilities) ||
    v.capabilities.length > workbenchCapabilities.length
  )
    return false;
  const caps: unknown[] = v.capabilities;
  return (
    new Set(caps).size === caps.length &&
    caps.every((c) => workbenchCapabilities.some((k) => k === c)) &&
    (!caps.includes("resume") || caps.includes("history")) &&
    (!caps.includes("workspaceWrite") || caps.includes("approvals"))
  );
}
export function isAgentBinding(v: unknown): v is AgentBinding {
  return (
    record(v) &&
    v.version === 1 &&
    id(v.conversationId) &&
    id(v.instanceId) &&
    id(v.nativeId) &&
    Number.isSafeInteger(v.generation) &&
    Number(v.generation) > 0 &&
    (v.head === undefined || id(v.head)) &&
    [
      "unbound",
      "active",
      "detached",
      "resuming",
      "busy",
      "invalid",
      "unknown",
    ].some((s) => s === v.state) &&
    (v.persistence === "persistent" ||
      v.persistence === "temporary" ||
      (v.persistence === "legacy" && v.state === "invalid")) &&
    Object.keys(v).every((k) =>
      [
        "version",
        "conversationId",
        "instanceId",
        "nativeId",
        "generation",
        "state",
        "persistence",
        "head",
      ].includes(k),
    )
  );
}
export function supports(
  profile: AgentProfile | undefined,
  capability: WorkbenchCapability,
): boolean {
  return isAgentProfile(profile) && profile.capabilities.includes(capability);
}
