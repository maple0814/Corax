import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { NativeFailure } from "../src/codex/native-history.js";
import { setup } from "./fixtures/continuity.js";

test("only a locally committed native Plan head requires a reset after restart; losing the mode prevents dispatch", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const agent = Object.assign(f.agent, {
    nativePlan: true,
    threadModel: () => "fixture",
  });
  const { sessionId, threadId } = await r.send({ type: "session.create" });
  assert(sessionId && threadId);
  const first = await r.send({
    type: "turn.send",
    sessionId,
    text: "/plan compare",
    messageId: "plan",
  });
  assert(first.turnId);
  r.finish(threadId, first.turnId, "interrupted");
  const binding = r.store.bindings.latest(sessionId)!;
  assert(r.store.bindings.hasPlanHead(binding));
  for (const patch of [
    { nativeId: "other" },
    { head: "other" },
    { conversationId: "other" },
  ])
    assert.equal(r.store.bindings.hasPlanHead({ ...binding, ...patch }), false);
  r.close();
  r = f.launch();
  const next = {
    type: "turn.send",
    sessionId,
    text: "quote /plan",
    messageId: "follow",
  } as const;
  agent.nativePlan = false;
  assert.equal((await r.send(next)).error?.code, "capability_unavailable");
  assert.equal(agent.turnStarts, 1);
  assert.equal(agent.resumes.length, 0);
  agent.nativePlan = true;
  const resets: boolean[] = [];
  agent.history.resume = async (id, head, reset) => {
    assert.equal(id, threadId);
    assert.equal(head, r.store.bindings.latest(sessionId)?.head);
    resets.push(!!reset);
  };
  const follow = await r.send(next);
  assert(follow.turnId);
  r.finish(threadId, follow.turnId);
  r.close();
  r = f.launch();
  assert((await r.send({ ...next, messageId: "again" })).ok);
  assert.deepEqual(resets, [true, false]);
  assert.equal(agent.threadStarts, 1);
  assert.equal(agent.turnStarts, 3);
});

for (const issue of [
  "success",
  "invalid",
  "capability",
  "head",
  "snapshot",
] as const)
  test(
    "stale resume or failed commit never dispatches: " + issue,
    async (t) => {
      const f = setup();
      t.after(f.cleanup);
      let r = f.launch();
      t.after(() => r.close());
      const { sessionId, threadId } = await r.send({ type: "session.create" });
      assert(sessionId && threadId);
      const { turnId } = await r.send({
        type: "turn.send",
        sessionId,
        text: "original",
        messageId: "first",
      });
      assert(turnId);
      r.finish(threadId, turnId);
      r.close();
      r = f.launch();
      const before = r.store.listEvents(sessionId, 0).events;
      const other = new DatabaseSync(r.store.path);
      const snapshot = () =>
        other
          .prepare("SELECT * FROM snapshot WHERE conversation_id=?")
          .get(sessionId);
      const previous = snapshot();
      try {
        f.agent.history.resume = async (id, head) => {
          assert.equal(id, threadId);
          assert.equal(head, turnId);
          assert.equal(r.store.bindings.latest(sessionId)?.state, "resuming");
          if (issue === "snapshot")
            other.exec(
              "CREATE TRIGGER lost BEFORE UPDATE ON snapshot BEGIN SELECT RAISE(ABORT,'fixture'); END;",
            );
          else if (issue === "head")
            other
              .prepare(
                "UPDATE agent_binding SET head='changed',state='detached' WHERE conversation_id=?",
              )
              .run(sessionId);
          else if (issue === "capability") f.agent.identity.version = "unknown";
          else f.agent.providerInstanceId = "codex:changed";
          if (issue === "invalid") throw new NativeFailure("native_invalid");
        };
        const response = await r.send({
          type: "turn.send",
          sessionId,
          text: "never sent",
          messageId: "second",
        });
        assert.equal(
          response.error?.code,
          issue === "snapshot" ? "native_unknown" : "binding_changed",
        );
        assert.deepEqual(snapshot(), previous);
        assert.deepEqual(r.store.listEvents(sessionId, 0).events, before);
        assert.equal(
          r.store.bindings.latest(sessionId)?.state,
          issue === "head" ? "detached" : "unknown",
        );
        assert.equal(
          r.store.bindings.latest(sessionId)?.head,
          issue === "head" ? "changed" : turnId,
        );
        assert.equal(
          other.prepare("SELECT COUNT(*) AS n FROM turn_receipt").get()?.n,
          1,
        );
        assert.equal(
          (await r.send({ type: "session.open", sessionId })).readOnly,
          issue !== "head" && issue !== "snapshot",
        );
        if (issue === "snapshot") other.exec("DROP TRIGGER lost");
      } finally {
        other.close();
      }
      r.close();
      r = f.launch();
      assert.deepEqual(r.store.listEvents(sessionId, 0).events, before);
      assert.equal(f.agent.turnStarts, 1);
      assert.equal(f.agent.threadStarts, 1);
    },
  );

test("an active session cannot dispatch after its instance changes", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const { sessionId } = await r.send({ type: "session.create" });
  assert(sessionId);
  f.agent.providerInstanceId = "codex:switched";
  assert.equal(
    (
      await r.send({
        type: "turn.send",
        sessionId,
        messageId: "no",
        text: "no",
      })
    ).error?.code,
    "binding_changed",
  );
  assert.equal(f.agent.turnStarts, 0);
  assert.equal(r.store.latestSequence(), 1);
});

test("no reservation or dispatch if the provider changes while resolving the model", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const { sessionId } = await r.send({ type: "session.create" });
  assert(sessionId);
  let switched = false;
  f.agent.listModels = async () => {
    f.agent.providerInstanceId = "codex:other";
    switched = true;
    return [{ id: "fixture", name: "Fixture", efforts: [], isDefault: true }];
  };
  const before = r.store.latestSequence();
  const result = await r.send({
    type: "turn.send",
    sessionId,
    messageId: "changed-in-flight",
    text: "/corax orchestrate inspect this project",
  });
  assert(switched);
  assert.equal(result.error?.code, "binding_changed");
  assert.equal(f.agent.turnStarts, 0);
  assert.equal(r.store.latestSequence(), before);
  assert.equal(
    r.store.bindings.receipt(sessionId, "send:changed-in-flight", ""),
    undefined,
  );
});
