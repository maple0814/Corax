import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { NativeHistory } from "../src/codex/native-history.js";
import { prefix, separator } from "../src/security/history-visibility.js";
import { setup } from "./fixtures/continuity.js";

function round(id: string, question = "native question") {
  return {
    id,
    status: "completed",
    items: [
      { type: "userMessage", id: "user", text: question },
      { type: "reasoning", id: "private", text: "PRIVATE_THOUGHT" },
      { type: "agentMessage", id: "a", text: "native first" },
      { type: "agentMessage", id: "b", text: "native last" },
    ],
  };
}

async function fixture(t: TestContext, imported = false) {
  const f = setup();
  const nativeId = imported ? "external" : "thread-1";
  const sync = { type: "history.import", nativeId } as const;
  const turns = imported ? [round("original")] : [];
  const calls: string[] = [];
  f.agent.history = new NativeHistory(f.workspace, async (method) => {
    calls.push(method);
    const thread = {
      id: nativeId,
      source: "cli",
      ephemeral: false,
      cwd: f.workspace,
      status: { type: "idle" },
      updatedAt: 1,
      turns,
    };
    if (method === "thread/list")
      return { id: 1, result: { data: [thread], nextCursor: null } };
    return {
      id: 2,
      result: {
        thread,
        cwd: f.workspace,
        approvalPolicy: "on-request",
        sandbox: { type: "readOnly" },
      },
    };
  });
  let r = f.launch();
  const db = new DatabaseSync(r.store.path);
  t.after(() => {
    db.close();
    r.close();
    f.cleanup();
  });
  const { sessionId: id } = await r.send(
    imported ? sync : { type: "session.create" },
  );
  assert(id);
  const send = () =>
    r.send({ type: "turn.send", sessionId: id, text: "local display" });
  async function start(question?: string) {
    const { turnId } = await send();
    assert(turnId);
    const turn = round(turnId, question);
    turns.push(turn);
    const item = (index: number, method = "item/completed") =>
      r.notify(method, { threadId: nativeId, turnId, item: turn.items[index] });
    const finish = (status = "completed", items?: unknown[]) =>
      r.notify("turn/completed", {
        threadId: nativeId,
        turn: { id: turnId, status, items },
      });
    return { turn, item, finish };
  }
  async function complete(question?: string) {
    const { turn, item, finish } = await start(question);
    turn.items.forEach((_, i) => item(i));
    finish();
    return turn;
  }
  const restart = () => {
    r.close();
    r = f.launch();
    calls.length = 0;
    return r;
  };
  const receipts = () =>
    db
      .prepare(
        "SELECT message_id,fingerprint,turn_id FROM turn_receipt WHERE message_id LIKE 'public:%' ORDER BY message_id",
      )
      .all();
  return {
    id,
    db,
    start,
    complete,
    restart,
    send,
    calls,
    turns,
    sync,
    receipts,
    agent: f.agent,
  };
}

for (const imported of [false, true]) {
  for (const index of [0, 2, 3]) {
    test(`${imported ? "imported" : "created"} local public item ${index} cannot be rewritten under the same round id`, async (t) => {
      const f = await fixture(t, imported);
      const first = await f.complete();
      await f.complete();
      const r = f.restart();
      const before = r.store.listEvents(f.id, 0);
      first.items[index].text = "different";
      f.turns.push(round("added"));
      assert.equal((await r.send(f.sync)).error?.code, "native_diverged");
      f.turns.pop();
      assert.equal((await f.send()).error?.code, "native_diverged");
      assert(!f.calls.includes("thread/resume"));
      assert.equal(f.agent.turnStarts, 2);
      assert.equal(r.store.bindings.latest(f.id)?.head, "turn-2");
      assert.deepEqual(r.store.listEvents(f.id, 0), before);
    });
  }
}

test("completed native receipts stay private and tolerate regenerated item ids, reasoning and clipped tails", async (t) => {
  const f = await fixture(t);
  const { turn, item, finish } = await f.start();
  turn.items[3].text = "x".repeat(9000) + "old";
  turn.items.forEach((_, i) => item(i));
  finish();
  const r = f.restart();
  const [receipt] = f.receipts();
  assert.equal(receipt?.message_id, "public:v1:1:turn-1");
  assert.match(String(receipt.fingerprint), /^[0-9a-f]{64}$/);
  const events = JSON.stringify(r.store.listEvents(f.id, 0));
  assert(!events.includes(String(receipt.fingerprint)));
  assert.doesNotMatch(
    events,
    /native question|native first|PRIVATE_THOUGHT|publicDigest|publicReceipt/,
  );
  turn.items[1].text = "other reasoning";
  turn.items[3].text = "x".repeat(9000) + "new";
  turn.items.forEach((it, i) => {
    it.id = `new-${i}`;
  });
  assert.equal((await f.send()).turnId, "turn-2");
});

test("a wrapped turn compares the standalone request, not the reference data or internal reply", async (t) => {
  const f = await fixture(t, true);
  const wrap = (reference: string, question: string) =>
    prefix + JSON.stringify({ agents: reference }) + separator + question;
  const turn = await f.complete(wrap("internal", "hello"));
  const r = f.restart();
  assert.equal(f.receipts().length, 1);
  turn.items[0].text = wrap("new", "hello");
  turn.items[2].text = "internal reply changed";
  assert((await r.send(f.sync)).ok);
  turn.items[0].text = wrap("new", "different");
  assert.equal((await f.send()).error?.code, "native_diverged");
  assert(!f.calls.includes("thread/resume"));
});

test("incomplete messages, ambiguous notifications and failed turns cannot invent a public baseline", async (t) => {
  const f = await fixture(t);
  for (const kind of [
    "missing",
    "duplicate",
    "unclosed",
    "reordered",
    "conflicting",
    "interrupted",
    "failed",
  ]) {
    const { turn, item, finish } = await f.start();
    if (kind === "reordered") item(2);
    if (kind !== "missing") item(0);
    if (kind === "duplicate") item(0);
    if (kind !== "reordered") item(2);
    item(3, kind === "unclosed" ? "item/started" : "item/completed");
    if (kind === "interrupted" || kind === "failed") turn.status = kind;
    finish(
      turn.status,
      kind === "conflicting" ? round(turn.id, "other").items : [],
    );
  }
  assert.deepEqual(f.receipts(), []);
  f.restart();
  assert((await f.send()).ok);
});

test("a damaged receipt stops both paths; removing the optional evidence restores old-format semantics", async (t) => {
  const f = await fixture(t);
  const turn = await f.complete();
  const r = f.restart();
  const before = r.store.latestSequence();
  for (const patch of [
    "turn_id='wrong'",
    "turn_id='turn-1',fingerprint='bad'",
  ]) {
    f.db.exec(
      `UPDATE turn_receipt SET ${patch} WHERE message_id LIKE 'public:%'`,
    );
    assert.equal((await r.send(f.sync)).error?.code, "native_unknown");
    assert.equal((await f.send()).error?.code, "native_unknown");
  }
  assert(!f.calls.includes("thread/resume"));
  assert.equal(r.store.latestSequence(), before);
  f.db.exec("DELETE FROM turn_receipt WHERE message_id LIKE 'public:%'");
  turn.items[2].text = "unverified change";
  assert((await f.send()).ok);
  assert.deepEqual(f.receipts(), []);
});

test("a rejected receipt insertion rolls back the terminal event and snapshot together", async (t) => {
  const f = await fixture(t);
  const { item, finish } = await f.start();
  item(0);
  item(2);
  item(3);
  const snapshot = () =>
    f.db.prepare("SELECT last_seq, state_json FROM snapshot").get();
  const before = snapshot();
  f.db.exec(
    "CREATE TRIGGER skip BEFORE INSERT ON turn_receipt WHEN NEW.message_id LIKE 'public:%' BEGIN SELECT RAISE(ABORT,'fixture'); END;",
  );
  assert.throws(() => finish(), /fixture/);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual(f.receipts(), []);
  assert.equal(
    f.db.prepare("SELECT seq FROM event WHERE type='turn.completed'").get(),
    undefined,
  );
  assert.equal(
    f.db.prepare("SELECT status FROM turn").get()?.status,
    "running",
  );
});
