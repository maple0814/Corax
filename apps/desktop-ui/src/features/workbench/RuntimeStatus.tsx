import type { SessionRuntimeStatus } from "@corax/protocol";
import type { Localized } from "../../app/workbench.js";

const fields = [
  ["backgroundTasks", "runtimeBackground"],
  ["nativeSessions", "runtimeNative"],
  ["mcpSessions", "runtimeMcp"],
  ["childAgents", "runtimeChildren"],
  ["approvals", "runtimeApprovals"],
  ["userInputs", "runtimeInputs"],
] as const;

export function RuntimeStatus({
  status,
  t,
}: Localized & { status?: SessionRuntimeStatus }) {
  if (!status) return null;
  const active = fields.filter(([field]) => status[field]);
  if (!active.length && status.reclaim === "ready") return null;
  return (
    <div className="runtime-status" role="status">
      <strong>{t("runtimeStatus")}</strong>
      {active.map(([field, label]) => (
        <span key={field}>
          {t(label).replace("{count}", String(status[field]))}
        </span>
      ))}
      {status.reclaim === "deferred" && <span>{t("runtimeDeferred")}</span>}
      {status.reclaim === "blocked" && <span>{t("runtimeBlocked")}</span>}
    </div>
  );
}
