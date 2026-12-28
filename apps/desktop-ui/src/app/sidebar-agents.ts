import type { Instance } from "../features/workbench/agent-projection.js";

/**
 * Keep every unclosed instance visible in the navigation rail. Unknown rows
 * remain useful after a disconnect because they explain which execution still
 * needs reconciliation.
 */
export function activeSidebarAgents(
  instances: readonly Instance[] | undefined,
  connected = true,
): Instance[] {
  return [...(instances ?? [])]
    .filter(
      (instance) =>
        !instance.end || (!connected && instance.reconciliationRequired),
    )
    .sort(
      (a, b) =>
        Date.parse(b.updated) - Date.parse(a.updated) ||
        (b.firstSeq ?? 0) - (a.firstSeq ?? 0) ||
        a.key.localeCompare(b.key),
    );
}
