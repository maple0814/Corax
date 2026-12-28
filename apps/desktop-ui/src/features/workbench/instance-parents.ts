import type { Instance } from "./agent-projection.js";

// A thread can start another turn while a prior child is still running. The
// first observation pins the specific parent, even after its own completion.
function matchesParent(child: Instance, parent: Instance) {
  if (
    child.role !== "child" ||
    !child.root ||
    child.root !== parent.root ||
    !child.parent ||
    child.parent !== parent.thread ||
    child.thread === parent.thread ||
    !child.turn ||
    !parent.turn ||
    child.api ||
    parent.api ||
    !child.firstSeq ||
    !parent.firstSeq ||
    parent.firstSeq >= child.firstSeq ||
    child.parentFirstSeq !== parent.firstSeq ||
    (parent.role !== "child" && parent.key !== child.root)
  )
    return false;
  const receipt = parent.nativeReceipt;
  if (child.nativeReceipt) {
    return (
      (parent.role === "main" || parent.role === "child") &&
      child.nativeReceipt.start === child.firstSeq &&
      receipt?.start === parent.firstSeq &&
      (receipt.end ?? Infinity) > child.firstSeq
    );
  }
  return !receipt && (parent.role === "child" || parent.role === "delegated");
}

export function instanceParents(rows: readonly Instance[]) {
  const unique = new Map<string, Instance | null>();
  for (const row of rows) unique.set(row.key, unique.has(row.key) ? null : row);
  const parents = new Map<string, Instance>();
  for (const row of rows) {
    if (!row.parentKey || unique.get(row.key) !== row) continue;
    const parent = unique.get(row.parentKey);
    if (parent && matchesParent(row, parent)) parents.set(row.key, parent);
  }
  return parents;
}
