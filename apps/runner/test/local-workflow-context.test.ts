import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { publicHistory } from "../src/context/public-history.js";
import { setup } from "./fixtures/continuity.js";
import { recordWorkflow } from "./fixtures/local-workflow.js";

for (const outcome of ["completed", "failed", "unknown"] as const)
  test(`cold local continuation carries verified ${outcome} workflow facts without private outputs or native history`, async (t) => {
    const f = setup();
    t.after(f.cleanup);
    const forbidden = (["list", "read", "resume"] as const).map((name) =>
      t.mock.method(f.agent.history, name, async () => {
        throw new Error("forbidden");
      }),
    );
    let r = f.launch();
    t.after(() => r.close());
    const { sessionId, threadId } = await r.send({
      type: "session.create",
      historySource: "corax",
    });
    assert(sessionId && threadId);
    const sent = await r.send({
      type: "turn.send",
      historySource: "corax",
      sessionId,
      text: "Inspect ORCHID then run the workflow",
      messageId: "first",
    });
    assert(sent.turnId);
    const nativeId = r.store.bindings.latest(sessionId)!.nativeId;
    r.notify("item/agentMessage/delta", {
      threadId: nativeId,
      turnId: sent.turnId,
      itemId: "answer",
      delta: "Waiting for execution. " + "x".repeat(8000),
    });
    r.finish(nativeId, sent.turnId);
    recordWorkflow(
      r.store,
      f.workspace,
      sessionId,
      threadId,
      "local-result",
      outcome,
    );
    const original = publicHistory(r.store, sessionId, threadId, "local");
    assert.match(original.content, /Corax recorded workflow facts/);
    assert.match(original.content, /"runId":"local-result"/);
    assert.match(
      original.content,
      new RegExp(
        `"state":"${outcome === "completed" ? "succeeded" : outcome}"`,
      ),
    );
    assert.doesNotMatch(
      original.content,
      /PRIVATE_|executor_unknown|executor_failed/,
    );
    assert(Buffer.byteLength(original.content) <= 8000);
    assert(Buffer.byteLength(JSON.stringify(original.content)) - 2 <= 8000);
    assert.equal(original.truncated, true);
    r.close();
    r = f.launch();
    const before = r.store.latestSequence();
    assert(
      (
        await r.send({
          type: "session.open",
          historySource: "corax",
          sessionId,
        })
      ).ok,
    );
    const preview = await r.send({
      type: "agent.handoff",
      historySource: "corax",
      sessionId,
      target: "codex",
    });
    assert.equal(preview.handoff?.summary, original.content);
    assert.equal(r.store.latestSequence(), before);
    const next = await r.send({
      type: "turn.send",
      historySource: "corax",
      sessionId,
      text: "What was the actual result?",
      messageId: "follow",
    });
    assert(next.turnId, JSON.stringify(next));
    assert.equal(next.threadId, threadId);
    assert.match(f.agent.prompts[1]!, /local-result/);
    assert.match(f.agent.prompts[1]!, /ORCHID/);
    assert.doesNotMatch(f.agent.prompts[1]!, /PRIVATE_/);
    assert(forbidden.every((call) => call.mock.callCount() === 0));
    assert.equal(f.agent.threadStarts, 2);
    assert.equal(r.store.listSessions(f.workspace).length, 1);
    assert(
      !publicHistory(r.store, sessionId, threadId, "transfer").content.includes(
        "local-result",
      ),
    );
  });

test("workflow context keeps the latest run and rejects a conflicting saved graph", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId && threadId);
  const sent = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId,
    text: "Compare results",
    messageId: "first",
  });
  assert(sent.turnId);
  r.finish(r.store.bindings.latest(sessionId)!.nativeId, sent.turnId);
  for (const id of ["old-run", "new-run"])
    recordWorkflow(r.store, f.workspace, sessionId, threadId, id, "completed");
  const history = publicHistory(r.store, sessionId, threadId, "local");
  assert.match(history.content, /new-run/);
  assert.doesNotMatch(history.content, /old-run/);
  assert.equal(history.truncated, true);
  const db = new DatabaseSync(r.store.path);
  try {
    db.prepare(
      "UPDATE event SET payload_json=json_set(payload_json,'$.nodes[0].evidence',99) WHERE type='workflow.graph' AND json_extract(payload_json,'$.runId')='new-run'",
    ).run();
  } finally {
    db.close();
  }
  assert.throws(
    () => publicHistory(r.store, sessionId, threadId, "local"),
    /event_replay_incomplete/,
  );
});
