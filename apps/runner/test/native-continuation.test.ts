import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { NativeHistory } from "../src/codex/native-history.js";
import { setup } from "./fixtures/continuity.js";

const turn = (id: string, status = "completed") => ({
  id,
  status,
  items: [{ type: "agentMessage", text: id }],
});

async function scenario(t: TestContext, imported: boolean, crash = false) {
  const f = setup();
  t.after(f.cleanup);
  const nativeId = imported ? "external" : "thread-1";
  const turns = imported ? [turn("older"), turn("imported")] : [];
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
      name: "same",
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
  t.after(() => r.close());
  const sync = { type: "history.import", nativeId } as const;
  const { sessionId } = await r.send(
    imported ? sync : { type: "session.create" },
  );
  assert(sessionId);
  for (const status of ["completed", "interrupted", "failed"]) {
    const { turnId } = await r.send({
      type: "turn.send",
      sessionId,
      text: status,
    });
    assert(turnId);
    turns.push(turn(turnId, status));
    if (!crash || status !== "failed") r.finish(nativeId, turnId, status);
  }
  r.close();
  r = f.launch();
  calls.length = 0;
  const send = () => r.send({ type: "turn.send", sessionId, text: "next" });
  return { r, turns, calls, send, sync, sessionId, agent: f.agent };
}

for (const imported of [false, true]) {
  const origin = imported ? "imported" : "created";
  for (const edit of [
    "replace",
    "drop",
    "insert",
    "reorder",
    "status",
    "rewrite-and-append",
  ]) {
    test(
      origin + " thread: a retained local head cannot mask " + edit,
      async (t) => {
        const { r, turns, calls, send, sync, sessionId, agent } =
          await scenario(t, imported);
        const before = r.store.listEvents(sessionId, 0);
        const start = turns.length - 3;
        if (edit === "drop") turns.splice(start, 1);
        if (edit === "insert") turns.splice(start, 0, turn("extra"));
        if (edit === "replace") turns[start].id = "replaced";
        if (edit === "reorder")
          [turns[start], turns[start + 1]] = [turns[start + 1], turns[start]];
        if (edit === "status" || edit === "rewrite-and-append")
          turns[start + 1].status = "completed";
        if (edit === "rewrite-and-append") turns.push(turn("external-next"));
        const merged = await r.send(sync);
        const resumed = await send();
        assert.deepEqual(
          [merged.error?.code, resumed.error?.code],
          ["native_diverged", "native_diverged"],
        );
        assert(!calls.includes("thread/resume"));
        assert.equal(r.store.bindings.latest(sessionId)?.head, "turn-3");
        assert.deepEqual(r.store.listEvents(sessionId, 0), before);
        assert.equal(agent.turnStarts, 3);
        assert.equal(agent.threadStarts, imported ? 0 : 1);
      },
    );
  }
  test(
    origin + " thread: explicit append is idempotent and permits the next send",
    async (t) => {
      const { r, turns, send, sync, sessionId, agent } = await scenario(
        t,
        imported,
      );
      turns.push(turn("external-next"));
      const before = r.store.latestSequence();
      assert.equal((await send()).error?.code, "native_diverged");
      for (let i = 0; i < 2; i++)
        assert.equal((await r.send(sync)).sessionId, sessionId);
      assert.equal(r.store.latestSequence(), before + 1);
      assert.equal((await send()).turnId, "turn-4");
      assert.equal(agent.turnStarts, 4);
    },
  );
}

test("restart interruption is not evidence of the native terminal state", async (t) => {
  const { send, calls } = await scenario(t, false, true);
  assert.equal((await send()).turnId, "turn-4");
  assert.deepEqual(calls, ["thread/list", "thread/read", "thread/resume"]);
});
