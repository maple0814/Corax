import type { Instance } from "./agent-projection.js";

export const instanceLimit = 256;

// Callers supply a new array in update order. A live root owns later usage,
// intervention and terminal events even after hundreds of child turns.
export function limitInstances(rows: Instance[]) {
  while (rows.length > instanceLimit) {
    let index = rows.findIndex((x) => x.end !== undefined);
    if (index < 0) index = rows.findIndex((x) => x.role === "child");
    rows.splice(Math.max(index, 0), 1);
  }
  return rows;
}
