import { isTurnPermission, type TurnPermission } from "@corax/protocol";
import { NativeFailure } from "./native-history.js";
export function writablePermission(mode?: TurnPermission) {
  return (
    mode === "auto" || mode === "auto-accept-edits" || mode === "full-access"
  );
}
export function supportsRelayPermissions(version?: string) {
  return (
    (process.platform === "win32" && version === "0.180.0") ||
    (process.platform === "darwin" && version === "0.177.4")
  );
}
export function codexTurnPermission(
  mode: TurnPermission,
  version?: string,
  relay = false,
) {
  if (
    (relay
      ? !supportsRelayPermissions(version)
      : version !== "0.177.4" || process.platform !== "darwin") ||
    !isTurnPermission(mode)
  )
    throw new NativeFailure("capability_unavailable");
  if (mode === "full-access")
    return {
      approvalsReviewer: "user",
      sandboxPolicy: { type: "dangerFullAccess" },
      // `never` would suppress browser and connected-app consent requests.
      approvalPolicy: {
        granular: {
          mcp_elicitations: true,
          request_permissions: false,
          rules: false,
          sandbox_approval: false,
          skill_approval: false,
        },
      },
    } as const;
  return {
    approvalsReviewer: mode === "auto" ? "auto_review" : "user",
    approvalPolicy:
      mode === "read-only"
        ? "never"
        : mode === "approval-required"
          ? "untrusted"
          : "on-request",
    sandboxPolicy: writablePermission(mode)
      ? {
          type: "workspaceWrite",
          writableRoots: [],
          networkAccess: false,
          excludeTmpdirEnvVar: false,
          excludeSlashTmp: false,
        }
      : { type: "readOnly", networkAccess: false },
  } as const;
}
