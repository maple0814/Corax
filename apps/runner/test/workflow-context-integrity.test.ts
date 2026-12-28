import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { publicHistory } from "../src/context/public-history.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { setup } from "./fixtures/continuity.js";
import { recordWorkflow } from "./fixtures/local-workflow.js";

async function fixture(t: TestContext) {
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
    text: "Retain the workflow result",
    messageId: "initial",
  });
  assert(sent.turnId);
  r.finish(r.store.bindings.latest(sessionId)!.nativeId, sent.turnId);
  const record = (id: string) =>
    recordWorkflow(
      r.store,
      f.workspace,
      sessionId,
      threadId,
      id,
      "completed",
      "publish",
    );
  record("first-run");
  return { f, r, sessionId, threadId, record };
}

test("workflow receipts do not consume the legacy history state allowance", async (t) => {
  const { r, sessionId, threadId } = await fixture(t);
  const modes = ["transfer", "reuse-native", "legacy-rebuild"] as const;
  const before = modes.map((mode) =>
    publicHistory(r.store, sessionId, threadId, mode),
  );
  for (let i = 0; i < 62; i++) {
    const seq = r.store.latestSequence() + 1;
    r.store.appendEvent({
      version: 1,
      seq,
      eventId: "many-" + seq,
      sessionId,
      threadId,
      occurredAt: "2026-12-25T00:00:00Z",
      type: "workflow.unavailable",
      payload: {
        runId: "many-" + i,
        revisionId: "revision",
        hash: "a".repeat(64),
        code: "graph_inconsistent",
      },
    });
  }
  assert.deepEqual(
    modes.map((mode) => publicHistory(r.store, sessionId, threadId, mode)),
    before,
  );
  assert.throws(
    () => publicHistory(r.store, sessionId, threadId, "local"),
    /event_replay_incomplete/,
  );
});

test("a missing latest graph rejects local continuation instead of reusing the previous run", async (t) => {
  const { r, sessionId, threadId, record } = await fixture(t);
  record("latest-run");
  const db = new DatabaseSync(r.store.path);
  try {
    db.prepare(
      "UPDATE event SET type='codex.notification',payload_json='{\"method\":\"missing_graph_fixture\"}' WHERE type='workflow.graph' AND json_extract(payload_json,'$.runId')='latest-run'",
    ).run();
  } finally {
    db.close();
  }
  for (const store of [r.store, Object.create(r.store) as SqliteStore]) {
    if (store !== r.store)
      Object.defineProperty(store, "publicHistoryWindow", { value: undefined });
    assert.throws(
      () => publicHistory(store, sessionId, threadId, "local"),
      /event_replay_incomplete/,
    );
  }
});

test("an unavailable workflow is carried as an explicit gap without claiming a result", async (t) => {
  const { r, sessionId, threadId } = await fixture(t);
  const graph = r.store
    .listEvents(sessionId, 0)
    .events.find((e) => e.type === "workflow.graph")!;
  const { runId, revisionId, hash } = graph.payload;
  const db = new DatabaseSync(r.store.path);
  try {
    db.prepare(
      "UPDATE event SET type='workflow.unavailable',payload_json=? WHERE seq=?",
    ).run(
      JSON.stringify({ runId, revisionId, hash, code: "graph_inconsistent" }),
      graph.seq,
    );
  } finally {
    db.close();
  }
  const history = publicHistory(r.store, sessionId, threadId, "local");
  assert.match(history.content, /"status":"unavailable"/);
  assert.match(history.content, /"code":"graph_inconsistent"/);
  assert.doesNotMatch(history.content, /PRIVATE_|"steps"|"completed"/);
  assert.equal(history.throughSeq, graph.seq);
  const legacy = Object.create(r.store) as SqliteStore;
  Object.defineProperty(legacy, "publicHistoryWindow", { value: undefined });
  assert.deepEqual(
    publicHistory(legacy, sessionId, threadId, "local"),
    history,
  );
});

test("a new workflow result invalidates a previously approved handoff and advances the source cursor", async (t) => {
  const { f, r, sessionId, threadId, record } = await fixture(t);
  const preview = () =>
    r.send({
      type: "agent.handoff",
      historySource: "corax",
      sessionId,
      target: "codex",
    });
  const previous = (await preview()).handoff;
  assert(previous);
  assert.equal(previous.truncated, false);
  record("next-run");
  const next = (await preview()).handoff;
  assert(next);
  assert.equal(next.truncated, true);
  assert.match(next.summary, /next-run/);
  assert.doesNotMatch(next.summary, /first-run|Retain the workflow result/);
  assert.notEqual(next.digest, previous.digest);
  assert(next.throughSeq > previous.throughSeq);
  const graph = r.store
    .listEvents(sessionId, 0)
    .events.filter((e) => e.type === "workflow.graph")
    .at(-1)!;
  assert.equal(next.throughSeq, graph.seq);
  const before = r.store.latestSequence();
  const calls = f.agent.turnStarts;
  assert.equal(
    (
      await r.send({
        type: "turn.send",
        historySource: "corax",
        sessionId,
        text: "continue",
        messageId: "old-preview",
        handoff: previous.digest,
      })
    ).error?.code,
    "binding_changed",
  );
  assert.equal(r.store.latestSequence(), before);
  assert.equal(f.agent.turnStarts, calls);
  assert.match(
    publicHistory(r.store, sessionId, threadId, "local").content,
    /next-run/,
  );
  r.store.recoverInterrupted();
  assert.equal((await preview()).error?.code, "binding_changed");
  assert.equal(f.agent.turnStarts, calls);
});
