import assert from "node:assert/strict";
import test from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import { NativeHistory } from "../src/codex/native-history.js";
import { setup } from "./fixtures/continuity.js";

test("an imported native turn cannot settle an unacknowledged send or cause a second dispatch", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const instanceId = f.agent.providerInstanceId;
  const nativeId = "external";
  const select = { type: "history.import", instanceId, nativeId } as const;
  const row = {
    id: nativeId,
    cwd: f.workspace,
    source: "cli",
    ephemeral: false,
    status: { type: "idle" },
    name: "same",
    updatedAt: 1,
    turns: [
      {
        id: "prior",
        status: "completed",
        items: [{ type: "agentMessage", text: "prior" }],
      },
    ],
  };
  const calls: string[] = [];
  f.agent.history = new NativeHistory(f.workspace, async (method, params) => {
    calls.push(method);
    if (method === "thread/list")
      return { id: 1, result: { data: [row], nextCursor: null } };
    assert.equal(params.threadId, nativeId);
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
  const { sessionId } = await r.send(select);
  assert(sessionId);
  const lost = {
    type: "turn.send",
    sessionId,
    messageId: "lost",
    text: "same question",
  } as const;
  const original = f.agent.startTurn.bind(f.agent);
  f.agent.startTurn = async (id, text) => {
    assert.equal(id, nativeId);
    const accepted = await original(id, text);
    row.turns.push({
      id: accepted.id,
      status: "completed",
      items: [
        { type: "userMessage", text: lost.text },
        { type: "agentMessage", text: "missed reply" },
      ],
    });
    row.updatedAt++;
    throw Error("fixture_lost_reply_and_notification");
  };
  assert.equal((await r.send(lost)).error?.code, "turn_start_uncertain");
  f.agent.startTurn = original;
  assert.equal(r.store.bindings.latest(sessionId)?.head, "prior");
  const next = { ...lost, messageId: "continue", text: "continue" };
  for (let i = 0; i < 2; i++) {
    r.close();
    r = f.launch();
    calls.length = 0;
    const open = await r.send({ type: "session.open", sessionId });
    assert.equal(open.continuation, "resume");
    assert.equal((await r.send(lost)).error?.code, "turn_state_unknown");
    assert.equal(
      (await r.send({ ...lost, text: "other" })).error?.code,
      "request_id_conflict",
    );
    assert.equal(calls.length, 0);
    if (!i) assert.equal((await r.send(next)).error?.code, "native_diverged");
    const { nativeHistory } = await r.send({
      type: "history.native",
      sessionId,
      instanceId,
    });
    const preview = nativeHistory?.[0];
    assert(preview);
    assert.equal(
      (await r.send({ ...select, sessionId, preview })).sessionId,
      sessionId,
    );
    assert.equal(r.store.bindings.latest(sessionId)?.head, "turn-1");
    assert.equal(r.store.listSessions(f.workspace).length, 1);
    const events: CoraxEvent[] = r.store.listEvents(sessionId, 0).events;
    assert.equal(events.filter((e) => e.type === "history.imported").length, 2);
    assert.equal(events.filter((e) => e.type === "message.created").length, 1);
    assert.equal(events.filter((e) => e.type === "turn.started").length, 0);
    assert.deepEqual(events.at(-1)?.payload.messages, [
      { role: "user", text: lost.text },
      { role: "assistant", text: "missed reply" },
    ]);
    assert.equal((await r.send(lost)).error?.code, "turn_state_unknown");
    assert.equal(r.store.latestSequence(), events.at(-1)?.seq);
    assert(!calls.includes("thread/resume"));
    assert.equal(f.agent.turnStarts, 1);
  }
  const sent = await r.send(next);
  assert.equal(sent.turnId, "turn-2");
  assert.equal(sent.sessionId, sessionId);
  r.finish(nativeId, sent.turnId!);
  assert.equal((await r.send(next)).turnId, sent.turnId);
  assert.equal((await r.send(lost)).error?.code, "turn_state_unknown");
  assert.equal(calls.filter((x) => x === "thread/resume").length, 1);
  assert.equal(f.agent.threadStarts, 0);
  assert.equal(f.agent.turnStarts, 2);
});
