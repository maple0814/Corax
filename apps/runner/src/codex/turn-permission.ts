import { isChatPermissionMode, type ChatPermissionMode } from "@corax/protocol";
import { NativeFailure } from "./native-history.js";

// Only the verified main-thread caller may choose the policy. These are
// replacements, not partial patches to a previous turn's sticky settings.
export function codexTurnPermission(
  mode: ChatPermissionMode,
  version?: string,
) {
  if (
    version !== "0.177.4" ||
    process.platform !== "darwin" ||
    !isChatPermissionMode(mode)
  )
    throw new NativeFailure("capability_unavailable");
  return {
    approvalsReviewer: "user",
    approvalPolicy: mode === "read-only" ? "never" : "on-request",
    sandboxPolicy:
      mode === "full-access"
        ? { type: "dangerFullAccess" }
        : { type: "readOnly", networkAccess: false },
  } as const;
}
