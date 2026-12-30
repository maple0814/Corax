import { isChatPermissionMode, type ChatPermissionMode } from "@corax/protocol";
// Session IDs survive a runner restart or carrier replacement. Never persist the workspace path.
export function conversationPermissions(
  sessionId: string,
  store?: Pick<Storage, "getItem" | "setItem">,
) {
  const key = `corax.chat.permission.v1:${sessionId}`;
  return {
    runtime(target: string, instanceId: string) {
      const route = `${key}:runtime`;
      const expected = JSON.stringify([target, instanceId]);
      return {
        enabled() {
          try {
            return (store ?? window.localStorage).getItem(route) === expected;
          } catch {
            return false;
          }
        },
        set(enabled: boolean) {
          try {
            const storage = store ?? window.localStorage;
            const value = enabled ? expected : "";
            storage.setItem(route, value);
            return storage.getItem(route) === value;
          } catch {
            return false;
          }
        },
      };
    },
    read(): ChatPermissionMode {
      try {
        const saved = (store ?? window.localStorage).getItem(key);
        if (isChatPermissionMode(saved)) return saved;
      } catch {
        /* No implicit escalation on unavailable storage. */
      }
      return "approval-required";
    },
    save(mode: ChatPermissionMode) {
      try {
        const target = store ?? window.localStorage;
        target.setItem(key, mode);
        return target.getItem(key) === mode;
      } catch {
        return false;
      }
    },
  };
}
