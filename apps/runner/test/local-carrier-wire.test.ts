import assert from "node:assert/strict";
import test from "node:test";
import { local, localWire, createLocal } from "./fixtures/local-wire.js";
import { sendCommand } from "./fixtures/runner-server.js";

for (const mode of [
  "wrong_root",
  "temporary",
  "child",
  "nonempty",
  "wrong_approval",
  "writable",
  "carrier_conflict",
  "domain_change",
  "lost_reply",
  "repeat_id",
]) {
  test(`local carrier: ${mode} cannot dispatch or displace a confirmed turn after restart`, async (t) => {
    const launch = localWire(t);
    const seed = await launch("approval_decline");
    const { sessionId, threadId, send } = await createLocal(seed);
    const original = await sendCommand(seed.f, "first", send);
    assert(
      original.turnId && original.threadId === threadId,
      original.error?.code,
    );
    const card = await seed.wait("approval.requested");
    assert(
      (
        await sendCommand(seed.f, "decline", {
          type: "approval.respond",
          sessionId,
          approvalId: String(card.payload.approvalId),
          decision: "decline",
        })
      ).ok,
    );
    await seed.wait("turn.completed");
    const before = seed.store.listEvents(sessionId, 0);
    const binding = seed.store.bindings.latest(sessionId);
    assert(binding && binding.nativeId !== threadId);
    assert.deepEqual(seed.requests(), ["thread/start", "turn/start"]);
    const followup = { ...send, messageId: "next", text: "Continue once" };
    for (const fault of [true, false]) {
      const current = await launch(fault ? mode : "success");
      const { f, store, requests, events } = current;
      const opened = await sendCommand(f, "open", {
        type: "session.open",
        sessionId,
        ...local,
      });
      assert(
        opened.ok &&
          opened.threadId === threadId &&
          "continuation" in opened &&
          opened.continuation === "local",
      );
      const attempt = await sendCommand(f, "attempt", followup);
      assert.equal(
        attempt.error?.code,
        fault ? "session_create_uncertain" : "turn_state_unknown",
      );
      assert.equal(
        (await sendCommand(f, "retry", followup)).error?.code,
        "turn_state_unknown",
      );
      assert.equal(
        (await sendCommand(f, "receipt", send)).turnId,
        original.turnId,
      );
      assert.equal(
        (await sendCommand(f, "conflict", { ...send, text: "different" })).error
          ?.code,
        "request_id_conflict",
      );
      assert.deepEqual(requests(), fault ? ["thread/start"] : []);
      assert.deepEqual(store.bindings.latest(sessionId), {
        ...binding,
        state: "detached",
      });
      assert.deepEqual(store.listEvents(sessionId, 0), before);
      assert.deepEqual(events, []);
    }
  });
}

test("a definitive thread rejection permits one explicit retry with matching aliases", async (t) => {
  const launch = localWire(t);
  const runner = await launch("carrier_retry");
  const { sessionId, threadId, send } = await createLocal(runner);
  const { f, requests, store } = runner;
  assert.equal(
    (await sendCommand(f, "first", send)).error?.code,
    "session_rejected",
  );
  assert.deepEqual(requests(), ["thread/start"]);
  assert(!store.bindings.latest(sessionId));
  const retry = await sendCommand(f, "retry", send);
  assert(retry.turnId && retry.threadId === threadId, retry.error?.code);
  await runner.wait("turn.completed");
  assert.equal(store.bindings.latest(sessionId)?.generation, 1);
  assert.deepEqual(requests(), ["thread/start", "thread/start", "turn/start"]);
  const cold = await launch("success");
  assert.equal(
    (await sendCommand(cold.f, "receipt", send)).turnId,
    retry.turnId,
  );
  assert.deepEqual(cold.requests(), []);
});
