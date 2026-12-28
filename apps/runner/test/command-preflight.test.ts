import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { defaultPolicy, isCoraxCommand } from "@corax/protocol";
import { restarted } from "./fixtures/cold-handoff.js";

for (const [text, code, executor] of [
  [" /model other", "capability_unavailable"],
  ["/resume\n/corax parallel task", "capability_unavailable"],
  ["@missing task", "model_not_available"],
  ["@executor task", "model_not_available"],
  ["@codex @executor task", "model_not_available"],
  ["/corax delegate @codex task", "model_not_available", "api:deepseek"],
] as const)
  test(`reject ${text.trim().split(/\s/)[0]} before cold resume or text delivery`, async (t) => {
    const { r, binding, requests, sessionId, command } = await restarted(t);
    assert(
      (
        await r.send({
          type: "policy.set",
          policy: { ...defaultPolicy, mode: "auto" },
        })
      ).ok,
    );
    const events = () => r.store.listEvents(sessionId, 0).events;
    const before = events();
    for (const recipient of [
      { type: "turn.send", sessionId } as const,
      command,
    ]) {
      const input = { ...recipient, messageId: randomUUID(), text, executor };
      assert(isCoraxCommand(input));
      const response = await r.send(input);
      assert.deepEqual(r.agent.calls, []);
      assert.equal(requests.length, 0);
      assert.equal(response.error?.code, code);
      assert.deepEqual(r.store.bindings.latest(sessionId), binding);
      assert.deepEqual(events(), before);
    }
  });

test("a receipt from before command recognition is queryable but cannot be reused for another draft", async (t) => {
  const { r, sessionId, binding } = await restarted(t);
  const text = "/model other";
  const messageId = randomUUID();
  const turn = { type: "turn.send", sessionId, messageId, text } as const;
  // Old v1 rows hashed the text and five omitted optional fields as nulls.
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([text, null, null, null, null, null]))
    .digest("hex");
  r.store.bindings.reserve(sessionId, "send:" + messageId, fingerprint);
  r.store.bindings.settle(sessionId, "send:" + messageId, binding.head!);
  assert.equal((await r.send(turn)).turnId, binding.head);
  assert.equal(
    (await r.send({ ...turn, text: "/other" })).error?.code,
    "request_id_conflict",
  );
  assert.deepEqual(r.agent.calls, []);
});

test("a rejected command consumes no message id, then quoted text resumes exactly once", async (t) => {
  const { r, sessionId, threadId } = await restarted(t);
  const turn = {
    type: "turn.send",
    sessionId,
    messageId: randomUUID(),
  } as const;
  assert.equal(
    (await r.send({ ...turn, text: "/permissions" })).error?.code,
    "capability_unavailable",
  );
  for (const text of ["> /permissions", "/tmp/report.md"]) {
    const input = {
      ...turn,
      text,
      messageId: text.startsWith(">") ? turn.messageId : randomUUID(),
    };
    const result = await r.send(input);
    assert(result.turnId);
    assert.equal(result.threadId, threadId);
    assert(r.agent.prompts.at(-1)?.endsWith(text));
    r.agent.finish(result.turnId);
    assert.equal((await r.send(input)).turnId, result.turnId);
  }
  assert.deepEqual(r.agent.calls, [
    "thread/list",
    "thread/read",
    "thread/resume",
    "turn/start",
    "turn/start",
  ]);
  assert.equal(r.agent.threadStarts, 0);
});
