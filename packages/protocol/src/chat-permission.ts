import { supports, type AgentProfile } from "./workbench.js";

export const chatPermissionModes = [
  "approval-required",
  "auto-accept-edits",
  "auto",
  "full-access",
] as const;
export type ChatPermissionMode = (typeof chatPermissionModes)[number];
// Legacy facts and internal isolation are never offered as chat preferences.
export type TurnPermission = ChatPermissionMode | "read-only" | "on-request";
export function isTurnPermission(value: unknown): value is TurnPermission {
  return (
    value === "read-only" ||
    value === "on-request" ||
    isChatPermissionMode(value)
  );
}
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
    /^(codex|codex-relay|claude|gemini|antigravity|grok-build):[a-f0-9]{32}$/.test(
      value.instanceId,
    )
  );
}
export function isCodexRelayInstance(value: unknown): boolean {
  return typeof value === "string" && /^codex-relay:[a-f0-9]{32}$/.test(value);
}
export function isIsolatedChat(profile?: AgentProfile): boolean {
  return (
    profile?.runtime === "antigravity" &&
    profile.runtimeVersion === "1.6.7" &&
    /^antigravity:[a-f0-9]{32}$/.test(profile.instanceId) &&
    profile.capabilities.length === 3 &&
    supports(profile, "readOnly") &&
    supports(profile, "stream") &&
    supports(profile, "interrupt")
  );
}
export function canChooseChatPermission(
  profile?: AgentProfile,
): profile is AgentProfile {
  return (
    ((profile?.runtime === "codex" &&
      isCodexRelayInstance(profile.instanceId) &&
      (profile.runtimeVersion === "0.180.0" ||
        profile.runtimeVersion === "0.177.4")) ||
      (profile?.runtime === "claude" &&
        (profile.runtimeVersion === "2.1.335" ||
          profile.runtimeVersion === "2.1.352") &&
        /^claude:[a-f0-9]{32}$/.test(profile.instanceId)) ||
      (profile?.runtime === "grok-build" &&
        profile.runtimeVersion === "1.0.112" &&
        /^grok-build:[a-f0-9]{32}$/.test(profile.instanceId)) ||
      (profile?.runtime === "gemini" &&
        (profile.runtimeVersion === "0.69.0" ||
          profile.runtimeVersion === "0.73.0") &&
        /^gemini:[a-f0-9]{32}$/.test(profile.instanceId)) ||
      (profile?.runtime === "codex" &&
        profile.runtimeVersion === "0.177.4" &&
        /^codex:[a-f0-9]{32}$/.test(profile.instanceId))) &&
    supports(profile, "chatPermissions") &&
    supports(profile, "approvals") &&
    (profile.runtime === "claude" ||
      profile.runtime === "grok-build" ||
      supports(profile, "readOnly"))
  );
}

const geminiModes = [
  "approval-required",
  "auto-accept-edits",
  "full-access",
] as const;
export function supportedChatPermissions(
  profile?: AgentProfile,
): readonly ChatPermissionMode[] {
  if (!canChooseChatPermission(profile)) return [];
  if (profile.runtime === "grok-build") return ["approval-required"];
  if (profile.runtime !== "gemini") return chatPermissionModes;
  return supports(profile, "workspaceWrite")
    ? geminiModes
    : ["approval-required"];
}
