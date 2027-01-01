import { conversationPermissions } from "./conversation-permissions.js";
import { useState } from "react";
import {
  isIsolatedChat,
  canChooseChatPermission,
  supportedChatPermissions,
  type AgentProfile,
  type ChatPermissionMode,
} from "@corax/protocol";
import { useDraftChoice } from "./draft-binding.js";

export type ChatPermissionControl = {
  modes?: readonly ChatPermissionMode[];
  relay?: boolean;
  agent?: "Claude Code" | "Gemini CLI" | "Grok Build";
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
  supervised?: boolean,
  relay?: AgentProfile,
  requireApproval = false,
) {
  const active = target === "codex" ? profile : relay;
  const available = canChooseChatPermission(active);
  const modes = supportedChatPermissions(active).filter(
    (mode) => !requireApproval || mode === "approval-required",
  );

  const gemini = relay?.runtime === "gemini";
  const enabled = useDraftChoice<string>(scope);
  const choice = useDraftChoice<ChatPermissionMode>(scope);
  const [blocked, setBlocked] = useState<string>();
  const owner = sessionId ?? scope;
  const preferred = sessionId
    ? conversationPermissions(sessionId).read()
    : (choice.value ?? initial);
  const trust = (id: string, next: ChatPermissionMode) =>
    gemini && target && relay
      ? conversationPermissions(id).runtime(
          target,
          relay.instanceId + ":" + next,
        )
      : undefined;
  const trusted =
    !gemini ||
    preferred === "approval-required" ||
    (sessionId
      ? trust(sessionId, preferred)?.enabled()
      : enabled.value ===
        JSON.stringify([target, relay.instanceId, preferred]));
  const restricted = relay?.runtime === "claude" && supervised;
  const mode =
    modes.includes(preferred) && trusted && !restricted
      ? preferred
      : "approval-required";
  const control: ChatPermissionControl | undefined = available
    ? {
        mode,
        modes,
        relay: !!relay,
        agent:
          relay?.runtime === "grok-build"
            ? "Grok Build"
            : gemini
              ? "Gemini CLI"
              : relay?.runtime === "claude"
                ? "Claude Code"
                : undefined,
        supervised: restricted,
        choose(next) {
          if (!modes.includes(next)) return;
          invalidate();
          if (
            sessionId &&
            ((gemini &&
              !trust(sessionId, next)?.set(next !== "approval-required")) ||
              !conversationPermissions(sessionId).save(next))
          ) {
            setBlocked(owner);
            failed();
            return;
          }
          setBlocked(undefined);
          enabled.choose(
            gemini
              ? JSON.stringify([target, relay.instanceId, next])
              : undefined,
          );
          choice.choose(next);
        },
      }
    : undefined;
  return {
    control,
    nativeProfile: relay,
    blocked: blocked === owner,
    forSend(ordinary: boolean) {
      if (ordinary && active && isIsolatedChat(active))
        return {
          mode: "approval-required" as const,
          instanceId: active.instanceId,
        };
      return ordinary && available
        ? { mode, instanceId: active.instanceId }
        : undefined;
    },
    bind(id: string) {
      if (
        !sessionId &&
        gemini &&
        mode !== "approval-required" &&
        !trust(id, mode)?.set(true)
      ) {
        setBlocked(id);
        failed();
        return false;
      }
      const preferences = conversationPermissions(id);
      if (
        sessionId
          ? preferences.read() === preferred
          : preferences.save(preferred)
      )
        return true;
      setBlocked(id);
      failed();
      return false;
    },
  };
}
