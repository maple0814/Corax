import assert from "node:assert/strict";
import { realpathSync } from "node:fs";
import test from "node:test";
import { NativeHistory } from "../src/codex/native-history.js";
import { setup } from "./fixtures/continuity.js";

const cwd = realpathSync(process.cwd());
const row = {
  id: "external",
  cwd,
  source: "cli",
  ephemeral: false,
  status: { type: "notLoaded" },
  name: "First",
  updatedAt: 7,
};
const other = { ...row, id: "other" };
const preview = { nativeId: row.id, title: row.name, updatedAt: row.updatedAt };

function scan(pages: unknown[][]) {
  let page = 0;
  const api = new NativeHistory(cwd, async (method, params) => {
    assert.equal(method, "thread/list");
    assert.equal(params.cursor, page ? String(page) : undefined);
    assert.equal(params.currentAccountOnly, true);
    const data = pages[page++];
    return {
      id: page,
      result: { data, nextCursor: page < pages.length ? String(page) : null },
    };
  });
  return api.list();
}

test("equal public previews deduplicate and preserve the order of unrelated conversations", async () => {
  const result = await scan([
    [row, other],
    [{ ...row, status: { type: "idle" } }],
  ]);
  assert.deepEqual(result, {
    items: [preview, { ...preview, nativeId: other.id }],
    truncated: false,
  });
});

for (const [reason, fields] of Object.entries({
  renamed: { name: "Later" },
  changed: { updatedAt: 8 },
  malformed: { updatedAt: -1 },
  busy: { status: { type: "active" } },
  archived: { archived: true },
  ephemeral: { ephemeral: true },
  child: { parentThreadId: "parent" },
  unscoped: { cwd: "." },
})) {
  test(`conflicting ${reason} records exclude only their ID in either order, including later duplicates`, async () => {
    const bad = { ...row, ...fields };
    for (const pages of [
      [[row, other, bad]],
      [[bad], [row, other]],
      [[row, other], [bad], [row]],
    ]) {
      const result = await scan(pages);
      assert.deepEqual(result, {
        items: [{ ...preview, nativeId: other.id }],
        truncated: false,
      });
    }
  });
}

test("a full page is checked for conflicts even after crossing the display cap", async () => {
  const first = Array.from({ length: 98 }, (_, i) => ({
    ...row,
    id: `stable-${i}`,
  }));
  const result = await scan([
    [row, ...first],
    [other, { ...row, id: "tail" }, { ...row, updatedAt: 9 }],
  ]);
  assert.equal(result.items.length, 100);
  assert.equal(result.truncated, false);
  assert.equal(
    result.items.some((item) => item.nativeId === row.id),
    false,
  );
  assert.equal(result.items.at(-1)?.nativeId, "tail");
  const capped = await scan([
    [row, ...first],
    [other, { ...row, id: "tail" }],
  ]);
  assert.equal(capped.items.length, 100);
  assert.equal(capped.truncated, true);
  assert.equal(capped.items.at(-1)?.nativeId, other.id);
  const fullThenConflict = await scan([
    [
      row,
      ...Array.from({ length: 99 }, (_, i) => ({ ...row, id: `full-${i}` })),
    ],
    [{ ...row, name: "late conflict" }],
  ]);
  assert.equal(
    fullThenConflict.items.some((item) => item.nativeId === row.id),
    false,
  );
  assert.equal(fullThenConflict.items.length, 99);
  assert.equal(fullThenConflict.truncated, false);
});

test("a full list never hides a cursor cycle; a late conflict frees a slot on the fifth page", async () => {
  const full = Array.from({ length: 100 }, (_, i) => ({
    ...row,
    id: `item-${i}`,
  }));
  const cyclic = new NativeHistory(cwd, async () => ({
    id: 1,
    result: { data: full, nextCursor: "loop" },
  }));
  await assert.rejects(cyclic.list(), /native_unknown/);
  const result = await scan([
    full,
    [other],
    [],
    [full[0]],
    [{ ...full[0], archived: true }],
    [row],
  ]);
  assert.equal(result.items.length, 100);
  assert.equal(result.items[0].nativeId, full[1].id);
  assert.equal(result.items.at(-1)?.nativeId, other.id);
  assert.equal(result.truncated, true);
});

test("a conflicting import rescan reads no body and leaves no local group; a fresh consistent choice imports once", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const saved = { ...row, cwd: f.workspace };
  const calls: string[] = [];
  let conflict = true;
  f.agent.history = new NativeHistory(f.workspace, async (method) => {
    calls.push(method);
    if (method === "thread/list") {
      const data = conflict
        ? [saved, { ...saved, name: "other title" }]
        : [saved];
      return { id: 1, result: { data, nextCursor: null } };
    }
    assert.equal(method, "thread/read");
    const turns = [
      {
        id: "first",
        status: "completed",
        items: [
          {
            type: "userMessage",
            id: "question",
            content: [{ type: "text", text: "hello" }],
          },
          { type: "agentMessage", id: "reply", text: "ok" },
        ],
      },
    ];
    return { id: 2, result: { thread: { ...saved, turns } } };
  });
  const command = {
    type: "history.import",
    nativeId: row.id,
    instanceId: f.agent.providerInstanceId,
    preview,
  } as const;
  const rejected = await r.send(command);
  assert.ok(rejected.error);
  assert.deepEqual(calls, ["thread/list"]);
  assert.deepEqual(r.store.listSessions(f.workspace), []);
  assert.equal(r.store.latestSequence(), 0);
  conflict = false;
  const accepted = await r.send(command);
  assert.ok(accepted.sessionId, accepted.error?.code);
  assert.deepEqual(calls, ["thread/list", "thread/list", "thread/read"]);
  assert.equal(r.store.listSessions(f.workspace).length, 1);
  assert.equal(f.agent.threadStarts + f.agent.turnStarts, 0);
});
