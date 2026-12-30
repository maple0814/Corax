import {
  canChooseChatPermission,
  type AgentProfile,
  type ChatPermissionMode,
} from "@corax/protocol";
import { useDraftChoice } from "./draft-binding.js";

export type ChatPermissionControl = {
  mode: ChatPermissionMode;
  choose: (mode: ChatPermissionMode) => void;
};
export function useChatPermission(
  scope: string,
  target: string | undefined,
  profile: AgentProfile | undefined,
  invalidate: () => void,
) {
  const available = target === "codex" && canChooseChatPermission(profile);
  const owner = (group: string) =>
    JSON.stringify([group, target, available ? profile.instanceId : null]);
  const choice = useDraftChoice<ChatPermissionMode>(owner(scope));
  const mode = choice.value ?? "read-only";
  const control: ChatPermissionControl | undefined = available
    ? {
        mode,
        choose(next) {
          invalidate();
          choice.choose(next);
        },
      }
    : undefined;
  return {
    control,
    forSend(ordinary: boolean) {
      return ordinary && available
        ? { mode, instanceId: profile.instanceId }
        : undefined;
    },
    bind(group: string, ordinary: boolean) {
      if (available) choice.choose(ordinary ? mode : undefined, owner(group));
    },
  };
}
