import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { sameNameProjects } from "./fixtures/same-name-projects.js";

test("A -> same-name B -> A isolates persisted history and resumes the original native head only on send", async (t) => {
  const { a, b, launch } = sameNameProjects(t);
  const first = await launch(a, b);
  const { sessionId, threadId } = await first.send({ type: "session.create" });
  assert(sessionId);
  assert.equal(threadId, a.id);
  for (const [index, text] of [a.marker, "stop", "follow up"].entries()) {
    const { turnId } = await first.send({
      type: "turn.send",
      sessionId,
      text,
      messageId: randomUUID(),
    });
    assert(turnId);
    if (index === 1) {
      assert((await first.send({ type: "turn.interrupt", sessionId })).ok);
      first.agent.finish(turnId, "interrupted");
    } else first.agent.finish(turnId);
  }
  const initial = await first.send({
    type: "session.replay",
    sessionId,
    lastSeq: 0,
  });
  assert(initial.events && initial.replayComplete);
  assert.deepEqual(
    initial.events
      .filter((e) => /^turn[.](completed|interrupted|failed)$/.test(e.type))
      .map((e) => e.turnId),
    a.turns.map((t) => t.id),
  );
  assert.equal(first.agent.threadStarts, 1);
  assert.equal(first.agent.turnStarts, 3);
  const second = await launch(b, a);
  assert.deepEqual((await second.send({ type: "session.list" })).sessions, []);
  for (const cmd of [
    { type: "session.open", sessionId },
    { type: "session.replay", sessionId, lastSeq: 0 },
    { type: "turn.send", sessionId, messageId: randomUUID(), text: "other" },
  ] as const) {
    const result = await second.send(cmd);
    assert.equal(result.error?.code, "session_not_found");
    assert(!JSON.stringify(result).includes(a.marker));
  }
  assert.deepEqual(
    (await second.send({ type: "history.native" })).nativeHistory?.map(
      (p) => p.nativeId,
    ),
    [b.id],
  );
  assert.equal(
    (await second.send({ type: "history.import", nativeId: a.id })).error?.code,
    "session_scope_mismatch",
  );
  assert.deepEqual(second.agent.calls, ["thread/list", "thread/list"]);
  const bid = (await second.send({ type: "session.create" })).sessionId;
  assert(bid && bid !== sessionId);
  const turn = (
    await second.send({
      type: "turn.send",
      sessionId: bid,
      messageId: randomUUID(),
      text: b.marker,
    })
  ).turnId;
  assert(turn);
  second.agent.finish(turn);
  const bEvents = await second.send({
    type: "session.replay",
    sessionId: bid,
    lastSeq: 0,
  });
  assert(JSON.stringify(bEvents).includes(b.marker));
  assert(!JSON.stringify(bEvents).includes(a.marker));
  const back = await launch(a, b);
  assert.deepEqual(
    (await back.send({ type: "session.list" })).sessions?.map((s) => s.id),
    [sessionId],
  );
  const opened = await back.send({ type: "session.open", sessionId });
  assert.equal(opened.threadId, a.id);
  assert.equal(opened.continuation, "resume");
  const before = await back.send({
    type: "session.replay",
    sessionId,
    lastSeq: 0,
  });
  assert.deepEqual(before.events, initial.events);
  assert(JSON.stringify(before).includes(a.marker));
  assert(!JSON.stringify(before).includes(b.marker));
  assert.deepEqual(back.agent.calls, []);
  assert.equal(back.agent.threadStarts, 0);
  const follow = {
    type: "turn.send",
    sessionId,
    messageId: randomUUID(),
    text: "continue here",
  } as const;
  const next = await back.send(follow);
  assert(next.turnId);
  back.agent.finish(next.turnId);
  assert.equal((await back.send(follow)).turnId, next.turnId);
  assert.deepEqual(back.agent.calls, [
    "thread/list",
    "thread/read",
    "thread/resume",
    "turn/start",
  ]);
  assert.equal(back.agent.threadStarts, 0);
  const replay = await back.send({
    type: "session.replay",
    sessionId,
    lastSeq: initial.nextSeq!,
  });
  assert(replay.events);
  assert.equal(replay.events[0]?.payload.reason, "native_resumed");
  assert.equal(
    replay.events.filter((e) => e.type === "turn.started").length,
    1,
  );
  assert(
    replay.events.every(
      (e) => e.sessionId === sessionId && e.threadId === a.id,
    ),
  );
  assert(!JSON.stringify(replay).includes(b.marker));
});
