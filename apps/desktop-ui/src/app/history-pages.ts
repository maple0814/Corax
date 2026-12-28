import type { SessionCursor, SessionSummary } from "@corax/protocol";
import { sessionRows, type SessionRow } from "./session-labels.js";

// Match SQLite's binary order, including ties. Locale collation can reorder
// punctuation or case and move a different conversation into the first five.
export function newestFirst(a: SessionCursor, b: SessionCursor) {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? -1 : 1;
  if (a.id === b.id) return 0;
  for (let i = 0; i < Math.min(a.id.length, b.id.length); i++) {
    const diff = b.id.codePointAt(i)! - a.id.codePointAt(i)!;
    if (diff) return diff;
  }
  return b.id.length - a.id.length;
}

type Range = { first: SessionCursor; next?: SessionCursor };

// A refreshed head can be completely newer than the cached list. Preserve
// each covered span until an explicit page bridges the gap between them.
export class HistoryPages {
  private ranges: Range[] = [];

  get next() {
    return this.ranges[0]?.next;
  }

  record(rows: SessionSummary[], next?: SessionCursor, before?: SessionCursor) {
    let prior = before;
    for (const row of rows) {
      if (prior && newestFirst(prior, row) >= 0)
        throw new Error("history_unavailable");
      prior = row;
    }
    const last = rows.at(-1);
    if (next && (!last || newestFirst(next, last) !== 0))
      throw new Error("history_unavailable");
    const first = before ?? rows[0];
    if (!first) {
      this.ranges = [];
      return;
    }
    const ranges = [...this.ranges, { first, next }].sort((a, b) =>
      newestFirst(a.first, b.first),
    );
    const merged: Range[] = [];
    for (const range of ranges) {
      const tail = merged.at(-1);
      if (!tail || (tail.next && newestFirst(tail.next, range.first) < 0))
        merged.push(range);
      else if (
        tail.next &&
        (!range.next || newestFirst(tail.next, range.next) < 0)
      )
        tail.next = range.next;
    }
    this.ranges = merged;
  }
}

export function mergeHistory(
  previous: SessionRow[],
  page: SessionSummary[],
  head: boolean,
) {
  const rows = new Map<string, SessionSummary>(previous.map((s) => [s.id, s]));
  for (const row of page) {
    const cached = rows.get(row.id);
    if (head || !cached || newestFirst(row, cached) < 0) rows.set(row.id, row);
  }
  return sessionRows(previous, [...rows.values()].sort(newestFirst));
}
