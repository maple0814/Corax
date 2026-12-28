import assert from "node:assert/strict";
import test from "node:test";
import { isCoraxCommandResultEnvelope } from "@corax/protocol";
import { setup } from "./fixtures/continuity.js";

test("Codex storage follows the saved group across restarts, independently of today's history capability", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const history = f.agent.history;
  const capability = (on: boolean) =>
    Object.defineProperty(f.agent, "history", {
      value: on ? history : undefined,
      configurable: true,
    });
  let r = f.launch();
  t.after(() => r.close());
  const groups = new Map<string, string>();
  for (const mode of ["temporary", "persistent"]) {
    capability(mode === "persistent");
    const created = await r.send({ type: "session.create" });
    assert(created.ok && created.sessionId);
    assert.equal(created.nativePersistence, mode);
    groups.set(created.sessionId, mode);
  }
  for (const stage of ["live", "offline", "online"]) {
    if (stage !== "live") {
      r.close();
      capability(stage === "online");
      r = f.launch();
    }
    for (const [sessionId, mode] of groups) {
      const opened = await r.send({ type: "session.open", sessionId });
      assert(
        isCoraxCommandResultEnvelope({
          ...opened,
          version: 1,
          kind: "result",
          requestId: "q",
        }),
      );
      assert.equal(
        opened.continuation,
        stage === "live"
          ? "live"
          : stage === "offline"
            ? "replay"
            : mode === "temporary"
              ? "rebuild"
              : "resume",
      );
      assert.equal(opened.nativePersistence, mode);
      assert.equal(opened.nativeHistory, undefined);
    }
  }
  assert.equal(f.agent.threadStarts, 2);
  assert.equal(f.agent.turnStarts, 0);
  assert.deepEqual(f.agent.resumes, []);
});
