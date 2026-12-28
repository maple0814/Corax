import type { Instance } from "./agent-projection.js";

type Target = { key: string; firstSeq: number };
export type MonitorSelections = ReadonlyMap<string, Target>;

type Row = Pick<Instance, "key" | "firstSeq">;
function target(rows: readonly Row[], key: string): Target | undefined {
  const matches = rows.filter((x) => x.key === key);
  const firstSeq = matches[0]?.firstSeq;
  if (
    matches.length === 1 &&
    firstSeq &&
    Number.isSafeInteger(firstSeq) &&
    firstSeq > 0
  )
    return { key, firstSeq };
}

export function rememberMonitor(
  previous: MonitorSelections,
  scope: string,
  rows: readonly Row[],
  key: string,
): MonitorSelections {
  const next = new Map(previous);
  next.delete(scope);
  next.set(scope, target(rows, key) ?? { key: "", firstSeq: 0 });
  if (next.size > 32) next.delete(next.keys().next().value!);
  return next;
}

export function selectedMonitor(
  choices: MonitorSelections,
  scope: string | undefined,
  rows: readonly Row[],
) {
  if (!scope) return;
  const choice = choices.get(scope);
  if (!choice) return;
  // Empty is the monitor's missing-selection option. Undefined would transfer
  // the detail and its controls to the first running instance during replay.
  return target(rows, choice.key)?.firstSeq === choice.firstSeq
    ? choice.key
    : "";
}
