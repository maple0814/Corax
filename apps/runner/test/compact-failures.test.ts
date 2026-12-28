import { strict as assert } from "node:assert";
import test from "node:test";
import { fixture } from "./fixtures/native-compact.js";
import { CodexRpcError } from "../src/codex/app-server.js";

if (process.platform === "darwin") {
  test("explicit compact rejection discards early frames; unknown start blocks sends and late item unblocks only its own turn", async (t) => {
    const {
      agent,
      r,
      seed,
      request,
      sessionId,
      threadId,
      start,
      item,
      accepted,
      events,
      basis,
    } = await fixture(t);
    await seed();
    const original = basis();
    agent.startCompact = async () => {
      start("foreign");
      item(false, "x", "foreign");
      throw new CodexRpcError("thread/compact/start", -32600, "rejected");
    };
    for (let i = 0; i < 2; i++)
      assert.equal((await r.send(request)).error?.code, "turn_rejected");
    assert.deepEqual(accepted, []);
    assert.deepEqual(basis(), original);
    const lost = { ...request, messageId: "lost" };
    agent.startCompact = async () => {
      throw new Error("lost");
    };
    assert.equal((await r.send(lost)).error?.code, "turn_start_uncertain");
    start();
    assert.equal(
      (await r.send({ type: "turn.interrupt", sessionId })).error?.code,
      "turn_state_unknown",
    );
    assert.equal(
      (await r.send({ ...request, text: "new", messageId: "new" })).error?.code,
      "turn_state_unknown",
    );
    item();
    assert.equal((await r.send(lost)).turnId, "ct");
    assert.equal(
      (await r.send({ type: "turn.interrupt", sessionId })).turnId,
      "ct",
    );
    assert.equal(agent.interruptCalls, 1);
    r.finish(threadId, "ct", "interrupted");
    assert.equal(events().at(-1)?.type, "turn.interrupted");
    assert.deepEqual(basis(), original);
  });

  test("empty reply without a native start times out and never permits blind retry or stop", async (t) => {
    const {
      r,
      seed,
      request,
      sessionId,
      requests,
      threadId,
      start,
      item,
      events,
    } = await fixture(t);
    await seed();
    assert.equal((await r.send(request)).error?.code, "turn_start_uncertain");
    const pending = await r.send({ type: "session.status", sessionId });
    assert(pending.ok && "status" in pending);
    assert.equal(pending.status, "start_unknown");
    assert.equal(pending.compactReady, undefined);
    assert.equal(
      (await r.send({ type: "turn.interrupt", sessionId })).error?.code,
      "turn_state_unknown",
    );
    assert(!(await r.send(request)).ok);
    assert.deepEqual(requests, [threadId]);
    start();
    item();
    item(true);
    r.finish(threadId, "ct");
    assert.equal((await r.send(request)).turnId, "ct");
    assert.equal(events().at(-1)?.type, "turn.completed");
    assert.deepEqual(requests, [threadId]);
  });

  test("rejected turn ownership cannot be replaced by another native start", async (t) => {
    const { agent, r, seed, request, sessionId, start, item, accepted } =
      await fixture(t);
    await seed();
    agent.acceptCompact = () => {
      throw new Error("owned");
    };
    agent.startCompact = async () => {
      start();
      item();
      throw new Error("lost");
    };
    assert.equal((await r.send(request)).error?.code, "turn_start_uncertain");
    agent.acceptCompact = (_, id) => {
      accepted.push(id);
    };
    start("other");
    item(false, "x", "other");
    assert.deepEqual(accepted, []);
    assert.equal(
      (await r.send({ type: "turn.interrupt", sessionId })).error?.code,
      "turn_state_unknown",
    );
  });

  for (const reason of [
    "missing",
    "no-start-item",
    "wrong",
    "failed",
    "tool",
    "legacy",
    "approval",
  ])
    test("compact cannot report success: " + reason, async (t) => {
      const {
        agent,
        r,
        seed,
        request,
        threadId,
        start,
        item,
        events,
        workspace,
      } = await fixture(t);
      await seed();
      agent.startCompact = async () => {
        start();
        if (reason === "no-start-item") r.finish(threadId, "ct");
        else item();
      };
      assert.equal((await r.send(request)).turnId, "ct");
      const ids = { threadId, turnId: "ct" };
      if (reason === "approval") {
        r.notify("thread/started", {
          thread: { parentThreadId: threadId, id: "child", cwd: workspace },
        });
        start("child-turn", "child");
        r.request({
          method: "item/commandExecution/requestApproval",
          id: 5,
          params: { ...ids, itemId: "c" },
        });
        assert.deepEqual(
          agent.serverRejections.map((x) => x.id),
          [5],
        );
        assert.deepEqual(agent.serverResponses, []);
        assert(!events().some((e) => e.type.startsWith("approval.")));
        item(true);
      }
      if (reason === "tool")
        r.notify("item/commandExecution/outputDelta", {
          ...ids,
          itemId: "c",
          delta: "unsolicited",
        });
      if (reason === "legacy") r.notify("thread/compacted", ids);
      if (reason === "wrong") item(true, "wrong");
      if (reason === "failed" || reason === "tool") item(true);
      if (reason !== "no-start-item")
        r.finish(threadId, "ct", reason === "failed" ? "failed" : "completed");
      assert.equal(events().at(-1)?.type, "turn.failed");
      assert.equal(
        events().at(-1)?.payload.code,
        reason === "failed" ? "codex_turn_failed" : "compact_unconfirmed",
      );
      assert(
        !events().some(
          (e) =>
            e.turnId === "ct" &&
            ["activity.updated", "agent.observed", "message.delta"].includes(
              e.type,
            ),
        ),
      );
    });
}
