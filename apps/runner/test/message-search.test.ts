import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import { openFixture, sendCommand } from "./fixtures/runner-server.js";
import { isCoraxCommandResultEnvelope } from "@corax/protocol";
import { setup } from "./fixtures/continuity.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";

const time = "2026-12-27T00:00:00.000Z";
function seed(store: SqliteStore, workspace: string, id: string) {
  const threadId = `thread-${id}`;
  store.saveSession({
    id,
    threadId,
    workspace,
    status: "idle",
    createdAt: time,
    updatedAt: time,
    contextSnapshot: {},
  });
  return (text: string) => {
    const seq = store.latestSequence() + 1;
    store.appendEvent({
      version: 1,
      seq,
      eventId: `event-${seq}`,
      type: "message.created",
      sessionId: id,
      threadId,
      occurredAt: time,
      payload: { messageId: `question-${seq}`, role: "user", text },
    });
    return seq;
  };
}

test("a question beyond the 128-row list survives restart; other workspaces, replies and sensitive values stay out", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const other = join(f.workspace, "other");
  mkdirSync(other);
  let r = f.launch();
  const ask = seed(r.store, f.workspace, "a");
  ask("old cafe\u0301 支付");
  const seq = ask(
    "😀".repeat(100) +
      " latest Café\n   支付 %_.* token=neverPublishValue " +
      "😀".repeat(100),
  );
  seed(r.store, other, "foreign")("Café 支付 foreign");
  for (let i = 0; i < 144; i++)
    seed(r.store, f.workspace, `z-${i}`)(`other ${i}`);
  assert(!r.store.listSessions(f.workspace).some((s) => s.id === "a"));
  r.close();
  r = f.launch();
  t.after(r.close);
  const before = r.store.latestSequence();
  const lookup = async (query: string) =>
    (await r.send({ type: "session.search", query })).messageSearch;
  const page = await lookup("CAFE\u0301 支付 %_.*");
  assert(
    page &&
      page.workspace === f.workspace &&
      page.hits.length === 1 &&
      !page.nextBefore,
  );
  const [hit] = page.hits;
  assert.equal(hit.id, "a");
  assert.equal(hit.seq, seq);
  assert.match(hit.excerpt, /latest Café 支付 %_\.\* token=\[REDACTED\]/u);
  assert(
    hit.excerpt.length <= 160 && !hit.excerpt.includes("neverPublishValue"),
  );
  assert.equal((await lookup("café 支付"))?.hits.length, 1);
  for (const query of ["neverPublishValue", "foreign", ".*["])
    assert.deepEqual((await lookup(query))?.hits, []);
  const open = await r.send({
    type: "session.open",
    sessionId: hit.id,
    historySource: "corax",
  });
  assert.equal(open.threadId, hit.threadId);
  assert.equal(open.continuation, "local");
  assert.equal(r.store.latestSequence(), before);
  assert.equal(f.agent.threadStarts, 0);
  assert.equal(f.agent.turnStarts, 0);
});

test("an empty bounded search can continue at the exact event, excluding newer arrivals", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  for (let i = 0; i < 6; i++) seed(r.store, f.workspace, `p-${i}`)("target");
  const ask = seed(r.store, f.workspace, "later");
  for (let i = 0; i < 256; i++) ask("no match");
  const lookup = async (before?: number) =>
    (
      await r.send({
        type: "session.search",
        query: "target",
        ...(before ? { before } : {}),
      })
    ).messageSearch!;
  const blank = await lookup();
  assert.deepEqual(blank.hits, []);
  assert.equal(blank.nextBefore, 7);
  ask("target");
  const middle = await lookup(blank.nextBefore);
  assert.deepEqual(
    middle.hits.map((h) => h.seq),
    [6, 5, 4, 3, 2],
  );
  assert.equal(middle.nextBefore, 2);
  const end = await lookup(middle.nextBefore);
  assert.deepEqual(
    end.hits.map((h) => h.seq),
    [1],
  );
  assert.equal(end.nextBefore, undefined);
});

test("searching for a model answer never matches an assistant delta or starts a new turn", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId);
  const { turnId } = await r.send({
    type: "turn.send",
    sessionId,
    messageId: "one",
    historySource: "corax",
    text: "original question",
  });
  assert(turnId);
  const threadId = r.store.bindings.latest(sessionId)!.nativeId;
  r.notify("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "a",
    delta: "assistant marker",
  });
  r.finish(threadId, turnId);
  assert(
    r.store
      .listEvents(sessionId, 0)
      .events.some((e) => e.type === "message.delta"),
  );
  const result = await r.send({
    type: "session.search",
    query: "assistant marker",
  });
  assert.deepEqual(result.messageSearch?.hits, []);
  assert.equal(f.agent.turnStarts, 1);
});

test("the bridge binds lookup IDs to the query and cursor, but never caches a stale excerpt", async (t) => {
  let store!: SqliteStore;
  const fixture = await openFixture((s) => {
    store = s;
  });
  t.after(() => fixture.close());
  const ask = seed(store, fixture.workspace, "local");
  ask("receipt one");
  const command = { type: "session.search", query: "receipt" } as const;
  const lookup = async () => {
    const result = await sendCommand(fixture, "search-one", command);
    assert(isCoraxCommandResultEnvelope(result));
    return result.messageSearch?.hits[0]?.excerpt;
  };
  assert.equal(await lookup(), "receipt one");
  ask("receipt two");
  assert.equal(await lookup(), "receipt two");
  for (const patch of [{ query: "other" }, { before: 2 }]) {
    const changed = await sendCommand(fixture, "search-one", {
      ...command,
      ...patch,
    });
    assert.equal(changed.error?.code, "request_id_conflict");
  }
  assert.equal(fixture.codex.threadStarts, 0);
  assert.equal(fixture.codex.turnStarts, 0);
});
