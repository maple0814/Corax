import {
  isProviderId,
  isRemoteRef,
  remoteAgent,
  projectChatOnly,
  isCliAgent,
  type CliAgent,
} from "./model-ref.js";
import { isNativeModel } from "./composer.js";
import { record, digestText } from "./plan.js";

export type ManagedAgentProfile = {
  id: string;
  name: string;
  target: string;
  enabled: boolean;
  requireApproval: boolean;
  readOnlyWorkflows: boolean;
  idleSeconds: number;
  disabledMcp: string[];
  reviewSource?: "builtin" | "off";
};
export const auxiliaryRoles = ["tool", "summary", "fallback"] as const;
export type AuxiliaryRole = (typeof auxiliaryRoles)[number];
export type ManagedSettings = {
  version: 1;
  revision: number;
  profiles: ManagedAgentProfile[];
  tool: string;
  summary: string;
  fallback: string;
  mcpOutput: "redact" | "reject";
};
export function emptyManagedSettings(): ManagedSettings {
  return {
    version: 1,
    revision: 0,
    profiles: [],
    tool: "",
    summary: "",
    fallback: "",
    mcpOutput: "reject",
  };
}
export function managedFor(
  settings: ManagedSettings | undefined,
  target: string | undefined,
) {
  return settings?.profiles.find((p) => p.enabled && p.target === target);
}
export function managedNameKey(s: string) {
  return s.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}
export function managedMcpName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    /^[a-zA-Z0-9_-]{1,96}$/.test(name) &&
    !Object.hasOwn(Object.prototype, name)
  );
}
function isProfile(v: unknown): v is ManagedAgentProfile {
  return (
    record(v) &&
    (v.reviewSource === undefined
      ? Object.keys(v).length === 8
      : Object.keys(v).length === 9 &&
        !isRemoteRef(v.target) &&
        (v.reviewSource === "builtin" || v.reviewSource === "off")) &&
    isProviderId(v.id) &&
    typeof v.name === "string" &&
    v.name.length <= 64 &&
    !!v.name &&
    v.name === v.name.trim() &&
    !/[\p{Cc}\p{Cf}]/u.test(v.name) &&
    (isRemoteRef(v.target) || isNativeModel(v.target)) &&
    typeof v.enabled === "boolean" &&
    typeof v.requireApproval === "boolean" &&
    typeof v.readOnlyWorkflows === "boolean" &&
    Number.isInteger(v.idleSeconds) &&
    Number(v.idleSeconds) >= 30 &&
    Number(v.idleSeconds) <= 1800 &&
    Array.isArray(v.disabledMcp) &&
    v.disabledMcp.length <= 32 &&
    new Set(v.disabledMcp).size === v.disabledMcp.length &&
    v.disabledMcp.every(managedMcpName) &&
    (!v.disabledMcp.length || remoteAgent(v.target) === "codex")
  );
}
export function isManagedSettings(v: unknown): v is ManagedSettings {
  if (
    !record(v) ||
    Object.keys(v).length !== 7 ||
    v.version !== 1 ||
    !Number.isSafeInteger(v.revision) ||
    Number(v.revision) < 0 ||
    Number(v.revision) > 2147483647 ||
    !Array.isArray(v.profiles) ||
    v.profiles.length > 24 ||
    !v.profiles.every(isProfile)
  )
    return false;
  const active = v.profiles.filter((p) => p.enabled);
  return (
    new Set(v.profiles.map((p) => p.id)).size === v.profiles.length &&
    new Set(v.profiles.map((p) => managedNameKey(p.name))).size ===
      v.profiles.length &&
    new Set(active.map((p) => p.target)).size === active.length &&
    auxiliaryRoles.every((role) => {
      const target = v[role];
      return (
        target === "" ||
        (role === "fallback"
          ? isRemoteRef(target) || isNativeModel(target)
          : isRemoteRef(target) && !projectChatOnly(target))
      );
    }) &&
    (v.mcpOutput === "redact" || v.mcpOutput === "reject") &&
    new TextEncoder().encode(JSON.stringify(v)).length <= 24576
  );
}
export type DispatchProfile = {
  revision: number;
  digest: string;
  profile?: ManagedAgentProfile;
};
export function isDispatchProfile(v: unknown): v is DispatchProfile {
  return (
    record(v) &&
    digestText(v.digest) &&
    Number.isSafeInteger(v.revision) &&
    Number(v.revision) > 0 &&
    (v.profile === undefined
      ? Object.keys(v).length === 2
      : Object.keys(v).length === 3 &&
        isProfile(v.profile) &&
        v.profile.enabled)
  );
}
export type RuntimeResource = {
  kind: CliAgent | "mcp" | "workflow" | "assessment" | "child";
  generation: string;
  state: "starting" | "running" | "idle" | "closing" | "blocked";
  startedAt: number;
  expiresAt?: number;
};
export function isRuntimeResources(items: unknown): items is RuntimeResource[] {
  return (
    Array.isArray(items) &&
    items.length <= 256 &&
    items.every(
      (x) =>
        record(x) &&
        Object.keys(x).length === 4 + Number(x.expiresAt !== undefined) &&
        (isCliAgent(x.kind) ||
          x.kind === "mcp" ||
          x.kind === "workflow" ||
          x.kind === "assessment" ||
          x.kind === "child") &&
        isProviderId(x.generation) &&
        ["starting", "running", "idle", "closing", "blocked"].some(
          (s) => s === x.state,
        ) &&
        Number.isSafeInteger(x.startedAt) &&
        Number(x.startedAt) >= 0 &&
        (x.expiresAt === undefined ||
          (x.state === "idle" &&
            Number.isSafeInteger(x.expiresAt) &&
            Number(x.expiresAt) >= Number(x.startedAt))),
    ) &&
    new Set(items.map((x) => x.generation)).size === items.length
  );
}
export type ResourceControl = {
  type: "runtime.control";
  sessionId: string;
  threadId: string;
  generation: string;
  action: "release" | "restart";
};
