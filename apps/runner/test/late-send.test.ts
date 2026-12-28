import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./fixtures/continuity.js";

for (const reply of ["late", "invalid", "old"] as const)
  test(
    "cold resume ignores stale start notifications and reconciles the correct message: " +
      reply,
    async (t) => {
      const f = setup();
      t.after(f.cleanup);
      let r = f.launch();
      t.after(() => r.close());
      const { sessionId, threadId } = await r.send({ type: "session.create" });
      assert(sessionId && threadId);
      const send = {
        type: "turn.send",
        sessionId,
        messageId: "current",
        text: "continue",
      } as const;
      for (const messageId of ["first", "second"]) {
        const prior = await r.send({ ...send, messageId });
        assert(prior.turnId);
        r.finish(threadId, prior.turnId);
      }
      r.close();
      r = f.launch();
      const orig = f.agent.startTurn.bind(f.agent);
      f.agent.startTurn = async (id, text) => {
        await orig(id, text);
        if (reply === "late") throw new Error("connection lost");
        return { id: reply === "old" ? "turn-1" : "bad id", raw: {} };
      };
      const result = await r.send(send);
      assert.equal(result.error?.code, "turn_start_uncertain");
      const seq = r.store.latestSequence();
      for (const id of ["turn-1", "turn-2", "invalid id"]) {
        r.started(threadId, id);
        assert.equal(r.store.latestSequence(), seq);
        assert.equal((await r.send(send)).error?.code, "turn_state_unknown");
      }
      assert.equal(r.store.bindings.latest(sessionId)?.head, "turn-2");
      r.started(threadId, "turn-3");
      r.finish(threadId, "turn-3");
      for (let i = 0; i < 2; i++) {
        r.close();
        r = f.launch();
        assert.equal((await r.send(send)).turnId, "turn-3");
        assert.equal(f.agent.turnStarts, 3);
        assert.equal(f.agent.threadStarts, 1);
        const events: import("@corax/protocol").CoraxEvent[] =
          r.store.listEvents(sessionId, 0).events;
        assert.deepEqual(
          events
            .filter((e) => e.type === "turn.started")
            .map((e) => [e.payload.messageId, e.turnId]),
          [
            ["first", "turn-1"],
            ["second", "turn-2"],
            ["current", "turn-3"],
          ],
        );
      }
    },
  );
