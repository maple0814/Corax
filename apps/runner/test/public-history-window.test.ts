import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import type { CoraxEvent } from "@corax/protocol";
import { setup } from "./fixtures/continuity.js";
import {
  historyForHandoff,
  publicHistory,
} from "../src/context/public-history.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";

function deltaBurst(
  store: SqliteStore,
  sessionId: string,
  threadId: string,
  turnId: string,
  count: number,
) {
  const db = new DatabaseSync(store.path);
  const first = store.latestSequence();
  try {
    db.exec("BEGIN IMMEDIATE");
    const insert = db.prepare(
      "INSERT INTO event (event_id,stream_key,seq,session_id,thread_id,turn_id,item_id,type,payload_json,occurred_at) VALUES (?,'runner',?,?,?,?,?,'message.delta',?,?)",
    );
    for (let i = 1; i <= count; i++)
      insert.run(
        `burst-${first + i}`,
        first + i,
        sessionId,
        threadId,
        turnId,
        "answer",
        JSON.stringify({ delta: "x" }),
        "2026-12-25T00:00:00Z",
      );
    db.exec("COMMIT");
  } finally {
    db.close();
  }
}

test("a conversation beyond 128 replay pages cold-continues and previews handoff without native history", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const nativeCalls = (["list", "read", "resume"] as const).map((name) =>
    t.mock.method(f.agent.history, name, async () => {
      throw new Error("native_history_forbidden");
    }),
  );
  const workspaceLookup = t.mock.method(
    f.agent,
    "matchesThreadWorkspace",
    async () => {
      throw new Error("native_history_forbidden");
    },
  );
  let r = f.launch();
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId && threadId);
  const first = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId,
    messageId: "long-first",
    text: "Preserve requirement ORCHID",
  });
  assert(first.turnId);
  deltaBurst(r.store, sessionId, threadId, first.turnId, 33000);
  r.finish(r.store.bindings.latest(sessionId)!.nativeId, first.turnId);
  const legacy = Object.create(r.store) as SqliteStore;
  Object.defineProperty(legacy, "publicHistoryWindow", { value: undefined });
  assert.throws(
    () => publicHistory(legacy, sessionId, threadId, "local"),
    /event_replay_incomplete/,
  );
  r.close();
  r = f.launch();
  t.after(r.close);
  assert.equal(
    (await r.send({ type: "session.open", historySource: "corax", sessionId }))
      .continuation,
    "local",
  );
  const count = r.store.latestSequence();
  const preview = await r.send({
    type: "agent.handoff",
    historySource: "corax",
    sessionId,
    target: "codex",
  });
  assert(preview.handoff, JSON.stringify(preview));
  assert.match(preview.handoff.summary, /ORCHID/);
  assert.equal(preview.handoff.truncated, true);
  assert.equal(preview.handoff.throughSeq, count);
  assert.equal(r.store.latestSequence(), count);
  const window = r.store.publicHistoryWindow(sessionId, threadId);
  assert([...window.events].length <= 576);
  const second = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId,
    messageId: "long-second",
    text: "Continue the original requirement",
  });
  assert(second.turnId, JSON.stringify(second));
  assert.equal(second.threadId, threadId);
  assert.match(f.agent.prompts[1]!, /ORCHID/);
  assert.equal(f.agent.threadStarts, 2);
  assert.equal(f.agent.turnStarts, 2);
  assert.equal(
    (
      await r.send({
        type: "turn.send",
        historySource: "corax",
        sessionId,
        messageId: "long-second",
        text: "Continue the original requirement",
      })
    ).turnId,
    second.turnId,
  );
  assert.equal(f.agent.turnStarts, 2);
  assert(nativeCalls.every((call) => call.mock.callCount() === 0));
  assert.equal(workspaceLookup.mock.callCount(), 0);
});

test("the recent window preserves public terminal semantics and the old store contract", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId && threadId);
  for (const status of ["completed", "interrupted", "failed"] as const) {
    const sent = await r.send({
      type: "turn.send",
      historySource: "corax",
      sessionId,
      messageId: `small-${status}`,
      text: `keep ${status} requirement`,
    });
    assert(sent.turnId);
    r.notify("item/agentMessage/delta", {
      threadId: r.store.bindings.latest(sessionId)!.nativeId,
      turnId: sent.turnId,
      itemId: "answer",
      delta: `answer ${status}`,
    });
    r.finish(r.store.bindings.latest(sessionId)!.nativeId, sent.turnId, status);
  }
  for (const mode of [
    "local",
    "transfer",
    "reuse-native",
    "legacy-rebuild",
  ] as const) {
    const actual = historyForHandoff(r.store, sessionId, threadId, mode);
    const legacy = Object.create(r.store) as SqliteStore;
    Object.defineProperty(legacy, "publicHistoryWindow", { value: undefined });
    assert.deepEqual(
      actual,
      historyForHandoff(legacy, sessionId, threadId, mode),
    );
  }
});

test("public commentary is retained as an event but omitted from handoff and local continuation text", async (t) => {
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
    messageId: "public-commentary",
    text: "Explain the runtime",
  });
  assert(sent.turnId);
  const nativeThread = r.store.bindings.latest(sessionId)!.nativeId;
  r.started(nativeThread, sent.turnId);
  r.notify("item/started", {
    threadId: nativeThread,
    turnId: sent.turnId,
    item: {
      id: "commentary",
      type: "agentMessage",
      phase: "commentary",
    },
  });
  r.notify("item/agentMessage/delta", {
    threadId: nativeThread,
    turnId: sent.turnId,
    itemId: "commentary",
    delta: "Checking the runner entry point. ",
  });
  r.notify("item/completed", {
    threadId: nativeThread,
    turnId: sent.turnId,
    item: {
      id: "commentary",
      type: "agentMessage",
      phase: "commentary",
      text: "Checking the runner entry point.",
    },
  });
  r.notify("item/started", {
    threadId: nativeThread,
    turnId: sent.turnId,
    item: {
      id: "answer",
      type: "agentMessage",
      phase: "final_answer",
    },
  });
  r.notify("item/agentMessage/delta", {
    threadId: nativeThread,
    turnId: sent.turnId,
    itemId: "answer",
    delta: "The runner starts from main.",
  });
  r.notify("item/completed", {
    threadId: nativeThread,
    turnId: sent.turnId,
    item: {
      id: "answer",
      type: "agentMessage",
      phase: "final_answer",
      text: "The runner starts from main.",
    },
  });
  r.finish(nativeThread, sent.turnId);

  const persistedEvents = r.store.listEvents(sessionId, 0).events;
  const progress = persistedEvents.find(
    (event) => event.type === "message.delta" && event.itemId === "commentary",
  );
  const final = persistedEvents.find(
    (event) => event.type === "message.delta" && event.itemId === "answer",
  );
  assert.equal(progress?.payload.publicProgress, true);
  assert.equal(final?.payload.publicProgress, undefined);
  const history = publicHistory(r.store, sessionId, threadId, "local");
  assert.match(JSON.stringify(history), /The runner starts from main/);
  assert.doesNotMatch(
    JSON.stringify(history),
    /Checking the runner entry point/,
  );
  const recent = r.store.recentHistory(sessionId, threadId);
  assert.deepEqual(recent.rounds[0]?.answers, ["The runner starts from main."]);
});

test("delta clipping keeps true terminal states and unfinished user requirements within both byte budgets", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  for (const status of ["completed", "failed", "interrupted"] as const) {
    const { sessionId, threadId } = await r.send({
      type: "session.create",
      historySource: "corax",
    });
    assert(sessionId && threadId);
    const sent = await r.send({
      type: "turn.send",
      historySource: "corax",
      sessionId,
      messageId: `clip-${status}`,
      text: `仍需满足 ${status} 🦉`,
    });
    assert(sent.turnId);
    deltaBurst(r.store, sessionId, threadId, sent.turnId, 1100);
    r.finish(r.store.bindings.latest(sessionId)!.nativeId, sent.turnId, status);
    const fit = publicHistory(r.store, sessionId, threadId, "local");
    assert.match(fit.content, new RegExp(status));
    assert.equal(fit.truncated, true);
    assert.equal(fit.throughSeq, r.store.latestSequence(sessionId));
    if (status !== "completed")
      assert.match(fit.content, new RegExp(`turn.${status}`));
    assert(Buffer.byteLength(fit.content) <= 8000);
    assert(Buffer.byteLength(JSON.stringify(fit.content)) - 2 <= 8000);
    if (status !== "completed")
      assert.equal(
        publicHistory(r.store, sessionId, threadId, "transfer").content,
        "",
      );
  }
});

test("only a bounded recent set is read and historical gaps or thread mismatches still reject", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId && threadId);
  for (let i = 0; i < 12; i++) {
    const sent = await r.send({
      type: "turn.send",
      historySource: "corax",
      sessionId,
      messageId: `round-${i}`,
      text: `retained-${i}-question`,
    });
    assert(sent.turnId);
    r.finish(r.store.bindings.latest(sessionId)!.nativeId, sent.turnId);
  }
  const fit = publicHistory(r.store, sessionId, threadId, "local");
  assert.equal(fit.truncated, true);
  assert.doesNotMatch(fit.content, /retained-[0-3]-question/);
  assert.match(fit.content, /retained-11-question/);
  assert.equal((fit.content.match(/User:/g) ?? []).length, 8);
  const db = new DatabaseSync(r.store.path);
  try {
    const first = r.store.listEvents(sessionId, 0).events[0]!;
    db.prepare("UPDATE event SET thread_id='foreign' WHERE seq=?").run(
      first.seq,
    );
    assert.throws(
      () => publicHistory(r.store, sessionId, threadId, "local"),
      /session_scope_mismatch/,
    );
    db.prepare("UPDATE event SET thread_id=? WHERE seq=?").run(
      threadId,
      first.seq,
    );
    db.prepare("DELETE FROM event WHERE seq=?").run(first.seq);
    assert.throws(
      () => publicHistory(r.store, sessionId, threadId, "local"),
      /event_replay_incomplete/,
    );
  } finally {
    db.close();
  }
});

test("invalid retained public records reject without making an empty or partial handoff", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId && threadId);
  const event: CoraxEvent = {
    version: 1,
    seq: r.store.latestSequence() + 1,
    eventId: "invalid-public",
    type: "message.created",
    sessionId,
    threadId,
    occurredAt: "2026-12-25T00:00:00Z",
    payload: {
      messageId: "unstarted",
      role: "user",
      text: "pending user request",
    },
  };
  r.store.appendEvent(event);
  const pending = historyForHandoff(r.store, sessionId, threadId, "local");
  assert.equal(pending.history.content, "");
  assert.equal(pending.history.throughSeq, 0);
  assert.equal(pending.history.truncated, true);
  assert.equal(pending.attemptSeq, event.seq);
  assert.equal(
    r.store.listEvents(sessionId, 0).events.at(-1)?.payload.text,
    "pending user request",
  );
  const db = new DatabaseSync(r.store.path);
  try {
    db.prepare("UPDATE event SET payload_json='{}' WHERE event_id=?").run(
      event.eventId,
    );
  } finally {
    db.close();
  }
  assert.throws(
    () => publicHistory(r.store, sessionId, threadId, "local"),
    /persistence_invalid_event/,
  );
});
