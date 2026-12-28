import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { NativeHistory } from "../src/codex/native-history.js";
import { setup } from "./fixtures/continuity.js";
import { openFixture, sendCommand } from "./fixtures/runner-server.js";

const instanceId = "codex:test";
const nativeId = "external";
const select = { type: "history.import", instanceId, nativeId } as const;
const preview = { nativeId, title: "same", updatedAt: 2 };
const turn = (id: string) => ({
  id,
  status: "completed",
  items: [{ type: "agentMessage", text: id }],
});

async function fixture(t: TestContext) {
  const f = setup();
  t.after(f.cleanup);
  const row = {
    id: nativeId,
    cwd: f.workspace,
    source: "cli",
    ephemeral: false,
    status: { type: "idle" },
    name: "same",
    updatedAt: 1,
    turns: [turn("first")],
  };
  const calls: string[] = [];
  let initial = true;
  const index = { data: [row], nextCursor: null };
  const hook: { afterRead?: () => void; afterList?: () => void } = {};
  f.agent.history = new NativeHistory(f.workspace, async (method, params) => {
    calls.push(method);
    if (method === "thread/list") {
      if (initial) return { id: 1, result: index };
      if (!params.includedThreadIds) {
        if (params.cursor !== undefined) {
          assert.equal(params.cursor, "older");
          return { id: 1, result: { data: [row], nextCursor: null } };
        }
        const data = Array.from({ length: 100 }, (_, i) => ({
          ...row,
          id: `other-${i}`,
        }));
        return { id: 1, result: { data, nextCursor: "older" } };
      }
      assert.deepEqual(params.includedThreadIds, [nativeId]);
      assert.equal(params.limit, 1);
      assert.equal(params.currentAccountOnly, true);
      assert.equal(params.useStateDbOnly, true);
      assert.equal(params.archived, false);
      hook.afterList?.();
      return { id: 1, result: index };
    }
    assert.equal(params.threadId, nativeId);
    if (method === "thread/read") hook.afterRead?.();
    return {
      id: 2,
      result: {
        thread: row,
        cwd: f.workspace,
        approvalPolicy: "on-request",
        sandbox: { type: "readOnly" },
      },
    };
  });
  const original = f.launch();
  const { sessionId } = await original
    .send(select)
    .finally(() => original.close());
  assert(sessionId);
  initial = false;
  row.turns.push(turn("missed"));
  row.updatedAt++;
  const r = f.launch();
  t.after(() => r.close());
  const list = { type: "history.native", sessionId, instanceId } as const;
  const apply = { ...select, sessionId, preview };
  const send = {
    type: "turn.send",
    sessionId,
    text: "next",
    messageId: "new-message",
  } as const;
  calls.length = 0;
  return {
    ...f,
    ...r,
    list,
    apply,
    sendNext: () => r.send(send),
    row,
    calls,
    sessionId,
    index,
    hook,
  };
}

test("a missed native turn can be reviewed beyond the project list and merged once before explicit continuation", async (t) => {
  const f = await fixture(t);
  const { sessionId } = f;
  assert.equal(
    (await f.send({ type: "session.open", sessionId })).continuation,
    "resume",
  );
  assert.equal((await f.sendNext()).error?.code, "native_diverged");
  assert.equal(f.store.bindings.latest(sessionId)?.state, "unknown");
  assert.equal(
    (await f.send({ type: "history.preview", sessionId })).error?.code,
    "binding_changed",
  );
  const general = await f.send({ type: "history.native", instanceId });
  assert.equal(general.nativeHistory?.length, 100);
  assert.equal(general.nativeHistoryTruncated, true);
  assert(!general.nativeHistory.some((item) => item.nativeId === nativeId));
  const targeted = await f.send(f.list);
  assert.deepEqual(targeted.nativeHistory, [preview]);
  assert.equal(targeted.sessionId, sessionId);
  assert.equal(f.store.latestSequence(), 1);
  for (let i = 0; i < 2; i++)
    assert.equal((await f.send(f.apply)).sessionId, sessionId);
  assert.equal(f.store.bindings.latest(sessionId)?.head, "missed");
  assert.equal(f.store.listSessions(f.workspace).length, 1);
  const events = f.store.listEvents(sessionId, 0).events;
  assert.equal(events.length, 2);
  assert.deepEqual(events[1].payload.messages, [
    { role: "assistant", text: "missed" },
  ]);
  assert.equal(f.agent.threadStarts + f.agent.turnStarts, 0);
  assert(!f.calls.includes("thread/resume"));
  const sent = await f.sendNext();
  assert(sent.ok && sent.turnId);
  assert.equal(sent.sessionId, sessionId);
  assert.deepEqual(f.calls.slice(-3), [
    "thread/list",
    "thread/read",
    "thread/resume",
  ]);
  assert.equal(f.agent.threadStarts, 0);
  assert.equal(f.agent.turnStarts, 1);
  f.finish(nativeId, sent.turnId);
  assert.equal((await f.send(f.list)).error?.code, "native_busy");
});

test("an explicit external import appends only a newly added native turn and stays idempotent after reopen", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const row = {
    id: nativeId,
    cwd: f.workspace,
    source: "cli",
    ephemeral: false,
    status: { type: "idle" },
    name: "same",
    updatedAt: 1,
    turns: [turn("first")],
  };
  const index = { data: [row], nextCursor: null };
  const calls: string[] = [];
  f.agent.history = new NativeHistory(f.workspace, async (method, params) => {
    calls.push(method);
    if (method === "thread/list") {
      if (params.includedThreadIds) {
        assert.deepEqual(params.includedThreadIds, [nativeId]);
        assert.equal(params.limit, 1);
      }
      return { id: 1, result: index };
    }
    assert.equal(params.threadId, nativeId);
    if (method === "thread/resume")
      return {
        id: 3,
        result: {
          thread: row,
          cwd: f.workspace,
          approvalPolicy: "on-request",
          sandbox: { type: "readOnly" },
        },
      };
    assert.equal(method, "thread/read");
    return {
      id: 2,
      result: {
        thread: row,
        cwd: f.workspace,
        approvalPolicy: "on-request",
        sandbox: { type: "readOnly" },
      },
    };
  });

  let r = f.launch();
  t.after(() => r.close());
  const first = await r.send(select);
  assert(first.sessionId);
  const firstEvents = r.store.listEvents(first.sessionId, 0).events;
  assert.equal(firstEvents.length, 1);
  assert.deepEqual(firstEvents[0]?.payload.messages, [
    { role: "assistant", text: "first" },
  ]);

  row.turns.push(turn("second"));
  row.updatedAt++;
  const list = await r.send({
    type: "history.native",
    sessionId: first.sessionId,
    instanceId,
  });
  const preview = list.nativeHistory?.[0];
  assert(preview);
  assert.equal(preview.updatedAt, 2);
  const appended = await r.send({
    ...select,
    sessionId: first.sessionId,
    preview,
  });
  assert.equal(appended.sessionId, first.sessionId);
  let events = r.store.listEvents(first.sessionId, 0).events;
  assert.equal(events.filter((e) => e.type === "history.imported").length, 2);
  assert.deepEqual(events[1]?.payload.messages, [
    { role: "assistant", text: "second" },
  ]);
  assert.equal(r.store.bindings.latest(first.sessionId)?.head, "second");

  const noChange = await r.send({
    ...select,
    sessionId: first.sessionId,
    preview,
  });
  assert.equal(noChange.sessionId, first.sessionId);
  events = r.store.listEvents(first.sessionId, 0).events;
  assert.equal(events.filter((e) => e.type === "history.imported").length, 2);
  assert.equal(events.filter((e) => e.type === "history.imported").length, 2);

  const continued = await r.send({
    type: "turn.send",
    sessionId: first.sessionId,
    text: "continue after incremental import",
    messageId: "after-import-message",
  });
  assert(continued.turnId);
  assert.equal(continued.sessionId, first.sessionId);
  assert.equal(f.agent.threadStarts, 0);
  assert.equal(f.agent.turnStarts, 1);
  assert.deepEqual(calls.slice(-3), [
    "thread/list",
    "thread/read",
    "thread/resume",
  ]);
  r.finish(nativeId, continued.turnId);
  row.turns.push(turn(continued.turnId));
  row.updatedAt++;

  r.close();
  r = f.launch();
  const reopened = await r.send({
    type: "history.native",
    sessionId: first.sessionId,
    instanceId,
  });
  const reopenedPreview = reopened.nativeHistory?.[0];
  assert(reopenedPreview);
  assert.equal(reopenedPreview.updatedAt, 3);
  assert.equal(reopenedPreview.nativeId, nativeId);
  events = r.store.listEvents(first.sessionId, 0).events;
  assert.equal(events.filter((e) => e.type === "history.imported").length, 2);

  const continuedAfterReopen = await r.send({
    type: "turn.send",
    sessionId: first.sessionId,
    text: "continue after reopen",
    messageId: "after-reopen-message",
  });
  assert(continuedAfterReopen.turnId);
  assert.equal(continuedAfterReopen.sessionId, first.sessionId);
  assert.equal(f.agent.threadStarts, 0);
  assert.equal(f.agent.turnStarts, 2);
  assert.deepEqual(calls.slice(-3), [
    "thread/list",
    "thread/read",
    "thread/resume",
  ]);
  r.finish(nativeId, continuedAfterReopen.turnId);
  events = r.store.listEvents(first.sessionId, 0).events;
  assert.equal(events.filter((e) => e.type === "history.imported").length, 2);
});

test("a bound refresh never falls back to another native thread or creates a conversation", async (t) => {
  const f = await fixture(t);
  for (const command of [f.list, f.apply]) {
    for (const change of [
      { sessionId: "missing" },
      { instanceId: "codex:other" },
    ])
      assert.equal(
        (await f.send({ ...command, ...change })).error?.code,
        "binding_changed",
      );
  }
  assert.equal(
    (
      await f.send({
        ...f.apply,
        nativeId: "other",
        preview: { ...preview, nativeId: "other" },
      })
    ).error?.code,
    "binding_changed",
  );
  assert.equal(f.calls.length, 0);
  f.index.data = [];
  assert.equal((await f.send(f.list)).error?.code, "native_unknown");
  f.index.data = [{ ...f.row, id: "other" }];
  assert.equal((await f.send(f.apply)).error?.code, "session_scope_mismatch");
  f.index.data = [f.row];
  f.row.name = "renamed";
  assert.equal((await f.send(f.apply)).error?.code, "native_diverged");
  assert(!f.calls.includes("thread/read"));
  f.row.name = preview.title;
  f.row.turns[0].items[0].text = "edited";
  assert.equal((await f.send(f.apply)).error?.code, "native_diverged");
  assert.equal(f.store.listSessions(f.workspace).length, 1);
  assert.equal(f.store.latestSequence(), 1);
  assert.equal(f.store.bindings.latest(f.sessionId)?.head, "first");
  assert.equal(f.agent.threadStarts + f.agent.turnStarts, 0);
});

for (const during of ["afterList", "afterRead"] as const)
  test("a bound refresh rechecks ownership " + during, async (t) => {
    const f = await fixture(t);
    f.hook[during] = () => {
      const binding = f.store.bindings.latest(f.sessionId)!;
      f.store.bindings.transition(binding, "busy");
    };
    assert.equal((await f.send(f.apply)).error?.code, "binding_changed");
    assert.equal(f.calls.includes("thread/read"), during === "afterRead");
    assert.equal(f.store.latestSequence(), 1);
    assert.equal(f.agent.threadStarts + f.agent.turnStarts, 0);
  });

test("a history import request ID binds the title and timestamp, independent of field order", async (t) => {
  const f = await openFixture();
  t.after(() => f.close());
  const send = (item: typeof preview) =>
    sendCommand(f, "same-preview", { ...select, preview: item });
  const first = await send(preview);
  assert.equal(first.error?.code, "capability_unavailable");
  assert.deepEqual(
    await send({ updatedAt: 2, nativeId, title: "same" }),
    first,
  );
  for (const change of [{ title: "new" }, { updatedAt: 3 }])
    assert.equal(
      (await send({ ...preview, ...change })).error?.code,
      "request_id_conflict",
    );
});
