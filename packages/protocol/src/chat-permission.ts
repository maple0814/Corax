import { supports, type AgentProfile } from "./workbench.js";

export const chatPermissionModes = [
  "read-only",
  "on-request",
  "full-access",
] as const;
export type ChatPermissionMode = (typeof chatPermissionModes)[number];
export type ChatPermission = { mode: ChatPermissionMode; instanceId: string };
export function isChatPermissionMode(
  value: unknown,
): value is ChatPermissionMode {
  return chatPermissionModes.some((mode) => mode === value);
}
export function isChatPermission(value: unknown): value is ChatPermission {
  return (
    !!value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === 2 &&
    "mode" in value &&
    isChatPermissionMode(value.mode) &&
    "instanceId" in value &&
    typeof value.instanceId === "string" &&
    /^codex:[a-f0-9]{32}$/.test(value.instanceId)
  );
}
export function canChooseChatPermission(
  profile?: AgentProfile,
): profile is AgentProfile {
  return (
    profile?.runtime === "codex" &&
    profile.runtimeVersion === "0.177.4" &&
    /^codex:[a-f0-9]{32}$/.test(profile.instanceId) &&
    supports(profile, "chatPermissions") &&
    supports(profile, "approvals") &&
    supports(profile, "readOnly")
  );
}
