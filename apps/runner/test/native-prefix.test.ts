import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test, { type TestContext } from "node:test";
import { NativeFailure, NativeHistory } from "../src/codex/native-history.js";
import { setup } from "./fixtures/continuity.js";

const select = { type: "history.import", nativeId: "external" } as const;
const turn = (id: string) => ({
  id,
  status: "completed",
  items: [
    { type: "agentMessage", text: id },
    { type: "reasoning", text: "INTERNAL_ONLY" },
  ],
});

function fixture(t: TestContext) {
  const f = setup();
  t.after(f.cleanup);
  const turns = [turn("first"), turn("head")];
  const calls: string[] = [];
  let changeOnResume = false;
  f.agent.history = new NativeHistory(f.workspace, async (method) => {
    calls.push(method);
    const row = {
      id: "external",
      source: "cli",
      ephemeral: false,
      cwd: f.workspace,
      status: { type: "idle" },
      updatedAt: 1,
      name: "same",
      turns,
    };
    if (method === "thread/list")
      return { id: 1, result: { data: [row], nextCursor: null } };
    if (method === "thread/resume" && changeOnResume)
      turns[0].items[0].text = "changed";
    return {
      id: 2,
      result: {
        thread: row,
        cwd: f.workspace,
        approvalPolicy: "on-request",
        sandbox: { type: "readOnly" },
      },
    };
  });
  let r = f.launch();
  t.after(() => r.close());
  return {
    agent: f.agent,
    turns,
    calls,
    r,
    change: () => {
      changeOnResume = true;
    },
    restart: () => {
      r.close();
      r = f.launch();
      return r;
    },
  };
}

for (const mode of ["id", "text", "status", "insert", "drop", "append"]) {
  test(
    "a retained native head cannot hide an edited import: " + mode,
    async (t) => {
      const f = fixture(t);
      const { sessionId } = await f.r.send(select);
      assert(sessionId);
      const r = f.restart();
      const before = r.store.listEvents(sessionId, 0);
      const [first] = f.turns;
      if (mode === "id") first.id = "other";
      if (mode === "text" || mode === "append") first.items[0].text = "other";
      if (mode === "append") f.turns.push(turn("more"));
      if (mode === "status") first.status = "interrupted";
      if (mode === "insert") f.turns.unshift(turn("earlier"));
      if (mode === "drop") f.turns.shift();
      assert.equal((await r.send(select)).error?.code, "native_diverged");
      if (mode !== "append") {
        const failed = await r.send({
          type: "turn.send",
          sessionId,
          text: "blocked",
        });
        assert.equal(failed.error?.code, "native_diverged");
        assert(!f.calls.includes("thread/resume"));
      }
      assert.equal(r.store.bindings.latest(sessionId)?.head, "head");
      assert.deepEqual(r.store.listEvents(sessionId, 0), before);
      assert.equal(f.agent.threadStarts + f.agent.turnStarts, 0);
    },
  );
}

test("a same-id public edit between read and resume cannot claim the thread", async (t) => {
  const f = fixture(t);
  const { sessionId } = await f.r.send(select);
  assert(sessionId);
  f.change();
  const result = await f.r.send({
    type: "turn.send",
    sessionId,
    text: "blocked",
  });
  assert.equal(result.error?.code, "native_diverged");
  assert.deepEqual(f.calls.slice(-2), ["thread/read", "thread/resume"]);
  assert.equal(f.r.store.latestSequence(), 1);
  assert.equal(f.agent.turnStarts, 0);
});

test("import receipt rolls back with its event, stays private and follows its generation beyond a local turn", async (t) => {
  const f = fixture(t);
  const { sessionId } = await f.r.send(select);
  assert(sessionId);
  const db = new DatabaseSync(f.r.store.path);
  const receipt = () =>
    db
      .prepare(
        "SELECT fingerprint,turn_id FROM turn_receipt WHERE message_id='import:v1:1'",
      )
      .get();
  try {
    const first = receipt();
    assert.equal(first?.turn_id, "head");
    f.turns[0].items[1].text = "CHANGED_PRIVATE";
    f.turns.push(turn("more"));
    db.exec(
      "CREATE TRIGGER skip BEFORE UPDATE ON turn_receipt BEGIN SELECT RAISE(ABORT,'fixture'); END;",
    );
    assert.equal((await f.r.send(select)).ok, false);
    assert.deepEqual(receipt(), first);
    assert.equal(f.r.store.latestSequence(), 1);
    assert.equal(f.r.store.bindings.latest(sessionId)?.head, "head");
    db.exec("DROP TRIGGER skip");
    for (let i = 0; i < 2; i++)
      assert.equal((await f.r.send(select)).sessionId, sessionId);
    const next = receipt();
    assert.equal(next?.turn_id, "more");
    assert.notEqual(first?.fingerprint, next?.fingerprint);
    const events = f.r.store.listEvents(sessionId, 0).events;
    assert.equal(events.length, 2);
    assert.doesNotMatch(
      JSON.stringify(events),
      /CHANGED_PRIVATE|INTERNAL_ONLY|[a-f0-9]{64}/,
    );
  } finally {
    db.close();
  }
  const { turnId } = await f.r.send({
    type: "turn.send",
    sessionId,
    text: "one",
  });
  assert(turnId);
  f.r.finish("external", turnId);
  f.turns.push(turn(turnId));
  const r = f.restart();
  f.turns[2].items[0].text = "changed later";
  const rejected = await r.send({
    type: "turn.send",
    sessionId,
    text: "blocked",
  });
  assert.equal(rejected.error?.code, "native_diverged");
  assert.equal(f.agent.turnStarts, 1);
});

test("an invalid receipt never lets recovery or import proceed; legacy heads only gain a receipt on the next append", async (t) => {
  const f = fixture(t);
  const { sessionId } = await f.r.send(select);
  assert(sessionId);
  const db = new DatabaseSync(f.r.store.path);
  try {
    db.exec(
      "UPDATE turn_receipt SET fingerprint='bad' WHERE message_id='import:v1:1'",
    );
    f.calls.length = 0;
    assert.equal((await f.r.send(select)).error?.code, "native_unknown");
    assert.equal(
      (await f.r.send({ type: "turn.send", sessionId, text: "blocked" })).error
        ?.code,
      "native_unknown",
    );
    assert.deepEqual(f.calls, ["thread/list"]);
    assert.equal(f.r.store.latestSequence(), 1);
    assert.equal(f.agent.turnStarts, 0);
    db.exec("DELETE FROM turn_receipt WHERE message_id='import:v1:1'");
    assert.equal((await f.r.send(select)).sessionId, sessionId);
    assert.equal(
      f.r.store.bindings.importAnchor(f.r.store.bindings.latest(sessionId)!),
      undefined,
    );
    f.turns.push(turn("next"));
    assert.equal((await f.r.send(select)).sessionId, sessionId);
    assert.equal(
      f.r.store.bindings.importAnchor(f.r.store.bindings.latest(sessionId)!)
        ?.head,
      "next",
    );
    assert.equal(f.r.store.latestSequence(), 2);
  } finally {
    db.close();
  }
});

test("confirmed rebuild does not validate the new native thread against an earlier generation's import", async (t) => {
  const f = fixture(t);
  const { sessionId } = await f.r.send(select);
  assert(sessionId);
  const original = f.r.store.bindings.latest(sessionId)!;
  assert(f.r.store.bindings.importAnchor(original));
  f.agent.history.resume = async () => {
    throw new NativeFailure("native_invalid");
  };
  assert.equal(
    (await f.r.send({ type: "turn.send", sessionId, text: "failed" })).error
      ?.code,
    "native_invalid",
  );
  const { rebuild } = await f.r.send({ type: "history.preview", sessionId });
  assert(rebuild);
  assert(
    (
      await f.r.send({
        type: "history.rebuild",
        sessionId,
        digest: rebuild.digest,
      })
    ).ok,
  );
  const r = f.restart();
  const next = r.store.bindings.latest(sessionId)!;
  assert.equal(next.generation, 2);
  assert.notEqual(next.nativeId, original.nativeId);
  assert.equal(r.store.bindings.importAnchor(next), undefined);
  assert(r.store.bindings.importAnchor(original));
  let resumed = false;
  f.agent.history.resume = async (id, _head, _reset, anchor) => {
    assert.equal(id, next.nativeId);
    assert.equal(anchor, undefined);
    resumed = true;
  };
  assert(
    (await r.send({ type: "turn.send", sessionId, text: "continue" })).turnId,
  );
  assert(resumed);
});
