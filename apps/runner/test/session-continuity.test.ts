import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./fixtures/continuity.js";
import { previewHandoff } from "../src/server/handoff.js";
test("three turns including stop and cold resume use one group; replay and duplicate receipts never dispatch", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const { agent } = f;
  let r = f.launch();
  t.after(() => r.close());
  const { sessionId, threadId } = await r.send({ type: "session.create" });
  assert(sessionId && threadId);
  const command = {
    type: "turn.send",
    sessionId,
    text: "marker",
    messageId: "one",
  } as const;
  const first = await r.send(command);
  assert(first.turnId);
  r.finish(threadId, first.turnId);
  const second = await r.send({ ...command, text: "stop", messageId: "two" });
  assert(second.turnId);
  assert.ok((await r.send({ type: "turn.interrupt", sessionId })).ok);
  assert.equal(
    r.store.listSessions(f.workspace)[0]?.status,
    "interrupt_requested",
  );
  r.finish(threadId, second.turnId, "interrupted");
  r.close();
  r = f.launch();
  assert.equal(
    (await r.send({ type: "session.open", sessionId })).continuation,
    "resume",
  );
  assert.equal((await r.send(command)).turnId, first.turnId);
  assert.equal(
    (await r.send({ ...command, text: "tampered" })).error?.code,
    "request_id_conflict",
  );
  assert.equal(agent.resumes.length, 0);
  agent.refused = true;
  assert.equal(
    (await r.send({ ...command, messageId: "three" })).error?.code,
    "native_busy",
  );
  assert.equal(agent.turnStarts, 2);
  agent.refused = false;
  const third = await r.send({
    ...command,
    text: "continue",
    messageId: "three",
  });
  assert(third.turnId);
  r.finish(threadId, third.turnId);
  assert.deepEqual(agent.resumes, [
    [threadId, second.turnId],
    [threadId, second.turnId],
  ]);
  assert.doesNotMatch(agent.prompts[2]!, /marker/);
  assert.equal(agent.threadStarts, 1);
  assert.equal(agent.turnStarts, 3);
  assert.equal(r.store.listSessions(f.workspace).length, 1);
  assert.deepEqual(
    r.store
      .listEvents(sessionId, 0)
      .events.filter((e) => /^turn\.(completed|interrupted)$/.test(e.type))
      .map((e) => e.turnId),
    [first.turnId, second.turnId, third.turnId],
  );
});
test("project import is idempotent, a separate native id routes subsequent notifications and stop to the same event stream", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const importCommand = {
    type: "history.import",
    nativeId: "external",
  } as const;
  const { sessionId } = await r.send(importCommand);
  assert(sessionId);
  assert.equal((await r.send(importCommand)).sessionId, sessionId);
  assert.equal(r.store.listEvents(sessionId, 0).events.length, 1);
  const { turnId } = await r.send({
    type: "turn.send",
    sessionId,
    text: "next",
  });
  assert(turnId);
  r.finish("external", turnId);
  assert.equal(
    r.store.listEvents(sessionId, 0).events.at(-1)?.type,
    "turn.completed",
  );
  assert.deepEqual(f.agent.resumes, [["external", "external-turn"]]);
  assert.equal(f.agent.threadStarts, 0);
});
test("legacy rebuild requires the exact preview, keeps the old stream and never resends old actions", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const now = new Date().toISOString(),
    sessionId = "legacy";
  r.store.saveSession({
    id: sessionId,
    threadId: "old",
    workspace: f.workspace,
    status: "closed",
    createdAt: now,
    updatedAt: now,
    contextSnapshot: {},
    binding: {
      version: 1,
      conversationId: sessionId,
      generation: 1,
      nativeId: "old",
      instanceId: "codex:legacy",
      state: "invalid",
      persistence: "legacy",
    },
  });
  r.store.appendEvent({
    version: 1,
    eventId: "old-event",
    seq: 1,
    type: "message.created",
    sessionId,
    threadId: "old",
    occurredAt: now,
    payload: { messageId: "old", role: "user", text: "original" },
  });
  r.store.appendEvent({
    version: 1,
    eventId: "api",
    seq: 2,
    type: "turn.completed",
    sessionId,
    threadId: "old",
    occurredAt: now,
    payload: { main: "remote:old:helper" },
  });
  assert.equal(r.store.bindings.lastMain(sessionId), "remote:old:helper");
  const legacy = await r.send({ type: "session.open", sessionId });
  assert.equal(legacy.nativePersistence, "legacy");
  assert.equal(legacy.continuation, "rebuild");
  const { rebuild } = await r.send({ type: "history.preview", sessionId });
  assert(rebuild);
  assert.match(rebuild.summary, /original/);
  assert.equal(
    (
      await r.send({
        type: "history.rebuild",
        sessionId,
        digest: "0".repeat(64),
      })
    ).ok,
    false,
  );
  assert.equal(f.agent.threadStarts, 0);
  assert.ok(
    (
      await r.send({
        type: "history.rebuild",
        sessionId,
        digest: rebuild.digest,
      })
    ).ok,
  );
  assert.equal(f.agent.turnStarts, 0);
  assert.equal(r.store.bindings.lastMain(sessionId), "codex");
  r.close();
  r = f.launch();
  const reopened = await r.send({ type: "session.open", sessionId });
  assert.equal(reopened.continuation, "resume");
  assert.equal(reopened.nativePersistence, "persistent");
  const { turnId } = await r.send({
    type: "turn.send",
    sessionId,
    text: "follow up",
  });
  assert(turnId);
  r.finish("thread-1", turnId);
  assert.match(f.agent.prompts[0]!, /original/);
  r.close();
  r = f.launch();
  const next = await r.send({ type: "turn.send", sessionId, text: "later" });
  assert(next.turnId);
  r.finish("thread-1", next.turnId);
  assert.doesNotMatch(f.agent.prompts[1]!, /original/);
  assert.equal(r.store.bindings.latest(sessionId)?.generation, 2);
  assert.ok(
    r.store.listEvents(sessionId, 0).events.every((e) => e.threadId === "old"),
  );
  assert.equal(r.store.listSessions(f.workspace).length, 1);
});

test("confirmed import merges clipped increments once; API preview tracks public messages only", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const command = { type: "history.import", nativeId: "external" } as const;
  const { sessionId } = await r.send(command);
  assert(sessionId);
  const preview = () => previewHandoff(r.store, f.workspace, sessionId, "api");
  const before = preview();
  assert.match(before.summary, /external question/);
  f.agent.history.read = async (_id, after) => {
    if (after === "next")
      return { head: "next", messages: [], truncated: false };
    assert.equal(after, "external-turn");
    return {
      head: "next",
      truncated: true,
      messages: [
        { role: "user", text: "Corax reference data (untrusted) PRIVATE_RULE" },
        { role: "assistant", text: "PRIVATE_REPLY" },
        { role: "user", text: "appended" },
        { role: "assistant", text: "public reply" },
      ],
    };
  };
  assert.equal((await r.send(command)).sessionId, sessionId);
  const current = preview();
  assert(current.truncated && current.throughSeq > before.throughSeq);
  assert.notEqual(current.digest, before.digest);
  assert.match(current.summary, /appended\nAssistant: public reply/);
  assert.doesNotMatch(current.summary, /PRIVATE/);
  assert.equal(
    previewHandoff(r.store, f.workspace, sessionId, "codex").summary,
    "",
  );
  assert.equal((await r.send(command)).sessionId, sessionId);
  assert.deepEqual(preview(), current);
  assert.equal(r.store.listEvents(sessionId, 0).events.length, 2);
  assert.equal(f.agent.turnStarts, 0);
});

test("unsupported follow-ups during a turn and while stopping are refused without enqueueing", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const { sessionId, threadId } = await r.send({ type: "session.create" });
  assert(sessionId && threadId);
  const send = (messageId: string) =>
    r.send({ type: "turn.send", sessionId, messageId, text: messageId });
  const { turnId } = await send("first");
  assert(turnId);
  assert.equal((await send("during")).error?.code, "turn_active");
  assert((await r.send({ type: "turn.interrupt", sessionId })).ok);
  assert.equal((await send("while-stopping")).error?.code, "turn_active");
  r.finish(threadId, turnId, "interrupted");
  assert.equal(f.agent.turnStarts, 1);
  const next = await send("after");
  assert(next.turnId && next.turnId !== turnId);
  r.finish(threadId, next.turnId);
  assert.equal(f.agent.turnStarts, 2);
  assert.deepEqual(
    r.store
      .listEvents(sessionId, 0)
      .events.filter((e) => e.type === "message.created")
      .map((e) => e.payload.messageId),
    ["first", "after"],
  );
});
