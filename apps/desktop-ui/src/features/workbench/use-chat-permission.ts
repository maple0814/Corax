import { conversationPermissions } from "./conversation-permissions.js";
import { useState } from "react";
import {
  canChooseChatPermission,
  supportsClaudeGateway,
  type ProviderTransport,
  type AgentProfile,
  type ChatPermissionMode,
} from "@corax/protocol";
import { useDraftChoice } from "./draft-binding.js";

export type ChatPermissionControl = {
  claude?: boolean;
  agent?: "Claude Code" | "Gemini CLI";
  toggle?: () => void;
  supervised?: boolean;
  mode: ChatPermissionMode;
  choose: (mode: ChatPermissionMode) => void;
};
export function useChatPermission(
  scope: string,
  sessionId: string | undefined,
  initial: ChatPermissionMode,
  failed: () => void,
  target: string | undefined,
  profile: AgentProfile | undefined,
  invalidate: () => void,
  claudeProfile?: AgentProfile,
  geminiProfile?: AgentProfile,
  supervised?: boolean,
  transport?: ProviderTransport,
) {
  const nativeProfile = transport === "gemini" ? geminiProfile : claudeProfile;
  const remote =
    (transport === "gemini" || supportsClaudeGateway(transport)) &&
    target?.startsWith("remote:") &&
    profile?.capabilities.includes("approvals") &&
    canChooseChatPermission(nativeProfile)
      ? target
      : undefined;
  const enabled = useDraftChoice<string>(scope);
  const runtime = (id: string) =>
    remote && nativeProfile
      ? conversationPermissions(id).runtime(remote, nativeProfile.instanceId)
      : undefined;
  const claude =
    !!remote &&
    (sessionId
      ? runtime(sessionId)?.enabled() === true
      : enabled.value === remote);
  const active = claude ? nativeProfile : profile;
  const available =
    (target === "codex" || claude) && canChooseChatPermission(active);
  const choice = useDraftChoice<ChatPermissionMode>(scope);
  const [blocked, setBlocked] = useState<string>();
  const owner = sessionId ?? scope;
  const mode = sessionId
    ? conversationPermissions(sessionId).read()
    : (choice.value ?? initial);
  const control: ChatPermissionControl | undefined =
    available || remote
      ? {
          mode,
          claude,
          agent: transport === "gemini" ? "Gemini CLI" : "Claude Code",
          supervised:
            claude && supervised && (mode === "auto" || mode === "full-access"),
          toggle: remote
            ? () => {
                invalidate();
                if (sessionId && !runtime(sessionId)?.set(!claude)) {
                  setBlocked(owner);
                  failed();
                  return;
                }
                setBlocked(undefined);
                enabled.choose(claude ? "" : remote);
              }
            : undefined,
          choose(next) {
            invalidate();
            if (sessionId && !conversationPermissions(sessionId).save(next)) {
              setBlocked(owner);
              failed();
              return;
            }
            setBlocked(undefined);
            choice.choose(next);
          },
        }
      : undefined;
  return {
    control,
    claude,
    nativeProfile,
    blocked: blocked === owner,
    forSend(ordinary: boolean) {
      return ordinary && available
        ? { mode, instanceId: active.instanceId }
        : undefined;
    },
    bind(id: string, nextScope: string) {
      if (claude) {
        if (!sessionId && !runtime(id)?.set(true)) {
          setBlocked(id);
          failed();
          return false;
        }
        enabled.choose(remote, nextScope);
      }
      const preferences = conversationPermissions(id);
      if (sessionId ? preferences.read() === mode : preferences.save(mode))
        return true;
      setBlocked(id);
      failed();
      return false;
    },
  };
}
