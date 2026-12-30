import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { setup } from "./fixtures/continuity.js";

const local = { historySource: "corax" } as const;

test("F3: an exclusive writer blocks a new reading; cold recovery keeps only committed usage and never dispatches", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const { sessionId } = await r.send({ type: "session.create", ...local });
  assert(sessionId);
  const { turnId } = await r.send({
    type: "turn.send",
    ...local,
    sessionId,
    text: "public",
    messageId: "check",
  });
  assert(turnId);
  const threadId = r.store.bindings.latest(sessionId)!.nativeId;
  const sample = (inputTokens: number) =>
    r.notify("thread/tokenUsage/updated", {
      threadId,
      turnId,
      tokenUsage: {
        last: { inputTokens },
        total: { totalTokens: inputTokens + 100 },
      },
    });
  sample(23);
  const before = r.store.listEvents(sessionId, 0).events;
  assert.equal(before.at(-1)?.type, "agent.observed");
  const writer = new DatabaseSync(r.store.path);
  try {
    writer.exec("BEGIN IMMEDIATE");
    assert.throws(() => sample(44), /database is locked/);
    assert.equal(r.store.latestSequence(), before.at(-1)?.seq);
    assert.deepEqual(r.store.listEvents(sessionId, 0).events, before);
  } finally {
    if (writer.isTransaction) writer.exec("ROLLBACK");
    writer.close();
  }
  r.close();
  r = f.launch();
  const replay = await r.send({
    type: "session.replay",
    sessionId,
    ...local,
    lastSeq: 0,
  });
  assert(replay.replayComplete && replay.events);
  assert.deepEqual(
    replay.events.filter((e) => e.type === "agent.observed"),
    [before.at(-1)],
  );
  assert.deepEqual(
    replay.events.map((e) => e.seq),
    replay.events.map((_, i) => i + 1),
  );
  assert.equal(f.agent.turnStarts, 1);
  assert.equal(f.agent.threadStarts, 1);
  assert.deepEqual(f.agent.resumes, []);
});

test("F3: a text-only turn does not invent children or borrow previous usage after a restart", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const { sessionId } = await r.send({ type: "session.create", ...local });
  assert(sessionId);
  const send = async (text: string) => {
    const { turnId } = await r.send({
      type: "turn.send",
      sessionId,
      ...local,
      text,
      messageId: text,
    });
    assert(turnId);
    return turnId;
  };
  const first = await send("measured");
  const threadId = r.store.bindings.latest(sessionId)!.nativeId;
  r.notify("thread/tokenUsage/updated", {
    threadId,
    turnId: first,
    tokenUsage: {
      last: { inputTokens: 15 },
      total: { totalTokens: 99 },
      modelContextWindow: 128,
    },
  });
  r.finish(threadId, first);
  const next = await send("text-only");
  r.notify("item/agentMessage/delta", {
    threadId,
    turnId: next,
    itemId: "text",
    delta: "我已启动十个助手",
  });
  r.finish(threadId, next);
  const events = r.store.listEvents(sessionId, 0).events;
  assert.deepEqual(
    events.filter((e) => e.type === "agent.observed").map((e) => e.turnId),
    [first],
  );
  assert(
    events.some(
      (e) =>
        e.turnId === next &&
        e.type === "message.delta" &&
        e.payload.delta === "我已启动十个助手",
    ),
  );
  r.close();
  r = f.launch();
  const replay = await r.send({
    type: "session.replay",
    sessionId,
    ...local,
    lastSeq: 0,
  });
  assert(replay.replayComplete);
  assert.deepEqual(replay.events, events);
  assert.equal(f.agent.turnStarts, 2);
  assert.equal(f.agent.threadStarts, 1);
  assert.deepEqual(f.agent.resumes, []);
});
