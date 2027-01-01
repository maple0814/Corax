import type { PlanRevision } from "@corax/protocol";
import { recordedConnection } from "./api-projection.js";

// A revision names the intended recipients. No live settings or run receipts
// participate in this lookup, including when restoring an older assignment.
function plannerConnection(r: PlanRevision) {
  const main = r.executors?.find((p) => p.id === "main");
  if (
    (r.mainInstance !== undefined && r.mainInstance !== r.plannerRef) ||
    (main &&
      (main.harness !== "api" ||
        main.ref !== r.plannerRef ||
        `${main.provider} · ${main.model}` !== r.author))
  )
    return;
  const parts = r.author.split(" · ");
  if (parts.length > 1) return recordedConnection(r.plannerRef, parts.at(-1));
}

function withConnection(label: string, connection?: string) {
  return connection ? `API [${connection}] · ${label}` : label;
}

export function plannerName(r: PlanRevision) {
  return withConnection(r.author, plannerConnection(r));
}

export function plannedExecutor(r: PlanRevision, id: string) {
  const profile = r.executors?.find((p) => p.id === id);
  const connection =
    profile?.harness !== "api"
      ? undefined
      : id === "main"
        ? plannerConnection(r)
        : recordedConnection(profile.ref, profile.model);
  return { id, profile, connection };
}

export function executorName(r: PlanRevision, id: string, details = false) {
  const { profile: p, connection } = plannedExecutor(r, id);
  if (!p) return id;
  const name = withConnection(`${p.provider} / ${p.model}`, connection);
  const stamp = p.managed;
  const label = stamp
    ? ["", stamp.profile?.name, "r" + stamp.revision]
        .filter((x) => x !== undefined)
        .join(" · ")
    : "";
  return (
    `${id} · ${name}` + label + (details ? ` · ${p.harness} ${p.version}` : "")
  );
}

export function executorOption(r: PlanRevision, id: string) {
  if (id === "main" && !r.executors?.some((p) => p.id === id)) {
    const connection = plannerConnection(r);
    if (connection) return `main · ${withConnection(r.author, connection)}`;
  }
  return executorName(r, id);
}
