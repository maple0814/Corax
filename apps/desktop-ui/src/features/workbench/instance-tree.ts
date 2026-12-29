import { instanceParents } from "./instance-parents.js";
import { inputWindow } from "@corax/protocol";
import type { Instance } from "./agent-projection.js";

export function staleReading(item: Instance, connected: boolean) {
  return item.state === "unknown" || (!connected && !item.end);
}

export function visibleWindow(item: Instance, connected: boolean) {
  return !item.compacted && !staleReading(item, connected)
    ? inputWindow(item.usage)
    : undefined;
}

export function contextAlert(
  item: Instance,
  connected: boolean,
  threshold: number,
) {
  if (
    !Number.isFinite(threshold) ||
    threshold < 0 ||
    threshold > 100 ||
    !connected ||
    item.end ||
    (item.state !== "running" && item.state !== "stopping")
  )
    return false;
  const reading = visibleWindow(item, connected);
  return reading !== undefined && reading.percent >= threshold;
}

export function monitorRows(
  order: readonly Instance[],
  selected: string | undefined,
  hideEnded: boolean,
  hideChildren: boolean,
  reveal: boolean,
) {
  const target = order.find((x) => x.key === selected);
  const visible = (x: Instance) =>
    (!hideEnded || !x.end) && (!hideChildren || x.role !== "child");
  const hidden = !!target && !visible(target);
  const rows = order.filter((x) => visible(x) || (reveal && target === x));
  // Never transfer a selected attempt's controls to its sibling on filtering
  // or when a bounded replay has dropped the original target.
  const item =
    selected !== undefined
      ? rows.find((x) => x.key === selected)
      : (rows.find((x) => !x.end && x.state === "running") ??
        rows.find((x) => !x.end && x.state === "stopping") ??
        rows.find((x) => !x.end) ??
        rows[0]);
  return { rows, item, hidden, missing: selected !== undefined && !target };
}

export function instanceTree(rows: readonly Instance[]) {
  const sorted = [...rows].sort(
    (a, b) =>
      Date.parse(b.start) - Date.parse(a.start) || a.key.localeCompare(b.key),
  );
  const parents = instanceParents(sorted);
  const children = new Map<string, Instance[]>();
  const detached = new Set<string>();
  for (const item of sorted) {
    if (!item.parent) continue;
    let key = parents.get(item.key)?.key;
    // Preserve the indentation of legacy rows without event numbers, but
    // never use a thread-only match as a navigation target.
    if (!item.firstSeq && item.parentKey === undefined) {
      const legacy = sorted.filter(
        (x) => !x.firstSeq && x.root === item.root && x.thread === item.parent,
      );
      if (legacy.length === 1) key = legacy[0].key;
    }
    if (!key) {
      detached.add(item.key);
      continue;
    }
    const group = children.get(key) ?? [];
    group.push(item);
    children.set(key, group);
  }
  const order: Instance[] = [];
  const depth = new Map<string, number>();
  function visit(item: Instance, level: number) {
    if (depth.has(item.key)) return;
    order.push(item);
    depth.set(item.key, Math.min(8, level));
    for (const child of children.get(item.key) ?? []) visit(child, level + 1);
  }
  for (const row of sorted) if (!row.parent) visit(row, 0);
  // Visit a clipped branch from its oldest surviving ancestor. Otherwise
  // its newest leaves would each become separate detached roots.
  for (const row of sorted) if (detached.has(row.key)) visit(row, 0);
  // Cyclic legacy records cannot establish a root.
  for (const row of sorted) {
    if (depth.has(row.key)) continue;
    detached.add(row.key);
    visit(row, 0);
  }
  return { order, depth, detached, parents };
}
