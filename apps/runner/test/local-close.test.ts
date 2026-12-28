import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./fixtures/continuity.js";
import { openFixture, sendCommand } from "./fixtures/runner-server.js";

const local = { historySource: "corax" } as const;
const close = (sessionId: string, threadId: string) =>
  ({ type: "session.close", sessionId, threadId, ...local }) as const;

test("a cold local selection can be dismissed twice without rewriting or forgetting history", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const seed = f.launch();
  const { sessionId, threadId } = await seed.send({
    type: "session.create",
    ...local,
  });
  assert(sessionId && threadId);
  const turn = await seed.send({
    type: "turn.send",
    sessionId,
    ...local,
    text: "remember the cold group",
    messageId: "question",
  });
  assert(turn.turnId);
  seed.finish(seed.store.bindings.latest(sessionId)!.nativeId, turn.turnId);
  seed.close();
  const r = f.launch();
  t.after(r.close);
  const forbidden = () => {
    throw new Error("unexpected_native_history");
  };
  const probes = [
    t.mock.method(f.agent, "matchesThreadWorkspace", forbidden),
    ...(["list", "read", "resume"] as const).map((k) =>
      t.mock.method(f.agent.history, k, forbidden),
    ),
  ];
  const open = { type: "session.open", ...local, sessionId } as const;
  const replay = {
    type: "session.replay",
    ...local,
    sessionId,
    lastSeq: 0,
  } as const;
  const opened = await r.send(open);
  assert.equal(opened.continuation, "local");
  const history = await r.send(replay);
  assert.match(JSON.stringify(history.events), /remember the cold group/);
  const before = r.store.listSessions(f.workspace);
  assert.equal(
    (await r.send({ type: "session.close", sessionId })).error?.code,
    "session_not_found",
  );
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await r.send(close(sessionId, threadId)), {
      ok: true,
      sessionId,
      threadId,
    });
  }
  assert.deepEqual(r.store.listSessions(f.workspace), before);
  assert.deepEqual(await r.send(open), opened);
  assert.deepEqual(await r.send(replay), history);
  assert.equal(f.agent.threadStarts, 1);
  assert.equal(f.agent.turnStarts, 1);
  for (const probe of probes) assert.equal(probe.mock.callCount(), 0);
});

test("a live local close targets the logical thread, waits behind send and releases only at rest", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    ...local,
  });
  assert(sessionId && threadId);
  const cmd = close(sessionId, threadId);
  assert.equal(
    (await r.send(close(sessionId, "another"))).error?.code,
    "session_scope_mismatch",
  );
  const sent = r.send({
    type: "turn.send",
    sessionId,
    ...local,
    text: "one turn",
  });
  const closing = r.send(cmd);
  const { turnId } = await sent;
  assert(turnId);
  assert.equal((await closing).error?.code, "turn_active");
  const carrier = r.store.bindings.latest(sessionId)!.nativeId;
  assert.notEqual(carrier, threadId);
  r.finish(carrier, turnId, "interrupted");
  assert.equal(
    (await r.send(close(sessionId, carrier))).error?.code,
    "session_scope_mismatch",
  );
  const seq = r.store.latestSequence();
  assert.deepEqual(await r.send(cmd), { ok: true, sessionId, threadId });
  assert.equal(
    (await r.send({ type: "session.status", sessionId })).error?.code,
    "session_not_found",
  );
  assert((await r.send(cmd)).ok);
  assert.equal(r.store.latestSequence(), seq + 1);
  assert.equal(r.store.findSession(f.workspace, sessionId)?.status, "closed");
});

test("cold close checks project, storage status and exact identity beyond the first 128 rows", async (t) => {
  const f = setup();
  const other = setup();
  t.after(f.cleanup);
  t.after(other.cleanup);
  const r = f.launch();
  t.after(r.close);
  const saved = {
    workspace: f.workspace,
    status: "idle",
    createdAt: "2026-12-25T00:00:00Z",
    updatedAt: "2026-12-25T00:00:00Z",
    contextSnapshot: {},
  } as const;
  r.store.saveSession({
    ...saved,
    id: "foreign",
    threadId: "other",
    workspace: other.workspace,
  });
  for (const id of ["foreign", "unknown"]) {
    assert.equal(
      (await r.send(close(id, "other"))).error?.code,
      "session_not_found",
    );
  }
  for (const status of [
    "starting",
    "start_unknown",
    "running",
    "interrupt_requested",
    "idle",
    "failed",
    "interrupted",
    "closed",
  ] as const) {
    r.store.saveSession({
      ...saved,
      id: status,
      threadId: "logical-" + status,
      status,
    });
    const result = await r.send(close(status, "logical-" + status));
    if (status === "running" || status === "interrupt_requested")
      assert.equal(result.error?.code, "turn_active");
    else if (status === "starting" || status === "start_unknown")
      assert.equal(result.error?.code, "turn_state_unknown");
    else assert(result.ok, status);
  }
  for (let i = 0; i < 130; i++)
    r.store.saveSession({ ...saved, id: `zz-${i}`, threadId: `thread-${i}` });
  assert(!r.store.listSessions(f.workspace).some((s) => s.id === "idle"));
  assert.equal(
    (await r.send(close("idle", "logical-failed"))).error?.code,
    "session_scope_mismatch",
  );
  assert((await r.send(close("idle", "logical-idle"))).ok);
  assert.equal(r.store.latestSequence(), 0);
  assert.equal(f.agent.threadStarts, 0);
});

test("a lost carrier reply cannot be hidden by dismissing the live owner", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    ...local,
  });
  assert(sessionId && threadId);
  const start = t.mock.method(f.agent, "startThread", async () => {
    throw new Error("lost reply");
  });
  const send = await r.send({
    type: "turn.send",
    sessionId,
    ...local,
    text: "unknown",
  });
  assert.equal(send.error?.code, "session_create_uncertain");
  assert.equal(
    (await r.send(close(sessionId, threadId))).error?.code,
    "turn_state_unknown",
  );
  assert((await r.send({ type: "session.status", sessionId })).ok);
  assert.equal(start.mock.callCount(), 1);
  assert.equal(f.agent.turnStarts, 0);
});

test("local close request identity includes the source and logical thread on the wire", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  const { sessionId, threadId } = await sendCommand(f, "create", {
    type: "session.create",
    ...local,
  });
  assert(sessionId && threadId);
  const cmd = close(sessionId, threadId);
  const done = await sendCommand(f, "dismiss", cmd);
  assert(done.ok, JSON.stringify(done));
  assert.equal(done.threadId, threadId);
  assert.deepEqual(await sendCommand(f, "dismiss", cmd), done);
  for (const conflict of [
    close(sessionId, "other"),
    { type: "session.close", sessionId } as const,
  ])
    assert.equal(
      (await sendCommand(f, "dismiss", conflict)).error?.code,
      "request_id_conflict",
    );
  assert((await sendCommand(f, "dismiss-again", cmd)).ok);
  assert.equal(f.codex.threadStarts, 0);
});
