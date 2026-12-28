import test from "node:test";
import assert from "node:assert/strict";
import { isContextAudit } from "@corax/protocol";
import { setup } from "./fixtures/continuity.js";

for (const persistence of ["temporary", "persistent"]) {
  test(
    persistence +
      " active thread keeps its own prior context, while local history still replays after interrupt",
    async (t) => {
      const f = setup();
      t.after(f.cleanup);
      if (persistence === "temporary")
        Object.defineProperty(f.agent, "history", { value: undefined });
      const r = f.launch();
      t.after(() => r.close());
      const { sessionId, threadId } = await r.send({ type: "session.create" });
      assert(sessionId && threadId);
      assert.equal(
        r.store.bindings.latest(sessionId)?.persistence,
        persistence,
      );
      for (const [index, text] of [
        "REMEMBER_FIRST",
        "INTERRUPT_SECOND",
        "follow up",
      ].entries()) {
        const { turnId } = await r.send({ type: "turn.send", sessionId, text });
        assert(turnId);
        if (index === 1)
          assert((await r.send({ type: "turn.interrupt", sessionId })).ok);
        r.finish(threadId, turnId, index === 1 ? "interrupted" : "completed");
      }
      const { prompts } = f.agent;
      assert.equal(prompts.length, 3);
      assert.match(prompts[0]!, /REMEMBER_FIRST/);
      assert.doesNotMatch(prompts[1]!, /REMEMBER_FIRST/);
      assert.doesNotMatch(prompts[2]!, /REMEMBER_FIRST|INTERRUPT_SECOND/);
      assert.match(prompts[2]!, /follow up$/);
      const events = r.store.listEvents(sessionId, 0).events;
      assert.deepEqual(
        events
          .filter((e) => e.type === "message.created")
          .map((e) => e.payload.text),
        ["REMEMBER_FIRST", "INTERRUPT_SECOND", "follow up"],
      );
      assert.equal(
        events.filter((e) => e.type === "turn.interrupted").length,
        1,
      );
      const audits = events
        .filter((e) => e.type === "turn.starting")
        .map((e) => e.payload.context);
      assert.equal(audits.length, 3);
      for (const audit of audits) {
        assert(isContextAudit(audit));
        assert.equal(audit.historyThroughSeq, 0);
        const history = audit.fragments.find((f) => f.source === "history");
        assert(history?.state === "empty" && history.bytes === 0);
      }
    },
  );
}
