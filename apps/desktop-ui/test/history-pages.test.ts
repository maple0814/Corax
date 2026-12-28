import assert from "node:assert/strict";
import test from "node:test";
import {
  HistoryPages,
  mergeHistory,
  newestFirst,
} from "../src/app/history-pages.js";
import type { SessionRow } from "../src/app/session-labels.js";
import { HistoryClient } from "./local-history-client.js";

test("a late older page and two bursts of new sessions leave both gaps reachable without rereading cached pages", async () => {
  const client = new HistoryClient();
  const pages = new HistoryPages();
  let rows: SessionRow[] = [];
  const read = async (count?: number) => {
    const before = count ? undefined : pages.next;
    if (count) client.count = count;
    else assert(before);
    const result = await client.command({
      type: "session.list",
      page: { limit: count ? 5 : 20, before },
    });
    pages.record(result.sessions!, result.nextSessionCursor, before);
    rows = mergeHistory(rows, result.sessions!, !before);
  };
  await read(46);
  client.hold = true;
  const pending = read();
  await read(75);
  await read(81);
  client.hold = false;
  client.release!();
  await pending;
  const cursors: string[] = [];
  while (pages.next && cursors.length < 8) {
    cursors.push(pages.next.id);
    await read();
  }
  assert.deepEqual(cursors, [
    "local-076",
    "local-056",
    "local-021",
    "local-001",
  ]);
  assert.equal(pages.next, undefined);
  assert.deepEqual(
    rows.map((r) => r.id),
    Array.from(
      { length: 81 },
      (_, i) => `local-${String(80 - i).padStart(3, "0")}`,
    ),
  );
  await read(81);
  assert.equal(pages.next, undefined);
});

test("an out-of-order page or mismatched cursor cannot hide the next valid page", async () => {
  const client = new HistoryClient();
  client.count = 9;
  const { sessions, nextSessionCursor: before } = await client.command({
    type: "session.list",
    page: { limit: 5 },
  });
  assert(sessions && before);
  const pages = new HistoryPages();
  pages.record(sessions, before);
  const rest = (
    await client.command({ type: "session.list", page: { limit: 20, before } })
  ).sessions!;
  for (const invalid of [sessions, [sessions[4], ...rest], [...rest].reverse()])
    assert.throws(
      () => pages.record(invalid, undefined, before),
      /history_unavailable/,
    );
  assert.throws(
    () => pages.record(rest, before, before),
    /history_unavailable/,
  );
  assert.equal(pages.next, before);
  pages.record(rest, undefined, before);
  assert.equal(pages.next, undefined);
  const ids = ["a", "Z", "_", "10", "1", "\uE000", "😀"];
  const sorted = ids.map((id) => ({ ...before, id })).sort(newestFirst);
  assert.deepEqual(
    sorted.map((s) => s.id),
    ids.sort((a, b) => Buffer.compare(Buffer.from(b), Buffer.from(a))),
  );
});
