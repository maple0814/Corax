import test from "node:test";
import assert from "node:assert/strict";
import { setup } from "./fixtures/continuity.js";
import { NativeHistory } from "../src/codex/native-history.js";
const list = { type: "history.native", instanceId: "codex:test" } as const;
const select = {
  type: "history.import",
  nativeId: "external",
  instanceId: "codex:test",
} as const;

test("a changed native preview cannot import or advance the saved head before a fresh selection", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const turn = (id: string) => ({
    id,
    status: "completed",
    items: [{ type: "agentMessage", text: id }],
  });
  const row = {
    id: select.nativeId,
    cwd: f.workspace,
    source: "cli",
    ephemeral: false,
    status: { type: "idle" },
    name: "original",
    updatedAt: 17,
    turns: [turn("first")],
  };
  let reads = 0;
  let changeDuringRead: (() => void) | undefined;
  f.agent.history = new NativeHistory(f.workspace, async (method) => {
    if (method === "thread/list") return { id: 1, result: { data: [row] } };
    assert.equal(method, "thread/read");
    reads++;
    changeDuringRead?.();
    return { id: 2, result: { thread: row } };
  });
  const choose = async () => ({
    ...select,
    preview: (await r.send(list)).nativeHistory![0]!,
  });
  const initial = await choose();
  row.name = "renamed";
  assert.equal((await r.send(initial)).error?.code, "native_diverged");
  assert.equal(reads, 0);
  const renamed = await choose();
  changeDuringRead = () => {
    row.updatedAt++;
  };
  assert.equal((await r.send(renamed)).error?.code, "native_diverged");
  assert.equal(reads, 1);
  assert.equal(r.store.listSessions(f.workspace).length, 0);
  assert.equal(
    r.store.bindings.find(select.instanceId, select.nativeId),
    undefined,
  );
  assert.equal(r.store.latestSequence(), 0);
  changeDuringRead = undefined;
  const fresh = await choose();
  const { sessionId } = await r.send(fresh);
  assert(sessionId);
  row.updatedAt++;
  row.turns.push(turn("second"));
  assert.equal((await r.send(fresh)).error?.code, "native_diverged");
  assert.equal(reads, 2);
  changeDuringRead = () => {
    row.name = "renamed again";
  };
  assert.equal((await r.send(await choose())).error?.code, "native_diverged");
  assert.equal(r.store.latestSequence(), 1);
  assert.equal(r.store.bindings.latest(sessionId)?.head, "first");
  changeDuringRead = undefined;
  const latest = await choose();
  for (let i = 0; i < 2; i++)
    assert.equal((await r.send(latest)).sessionId, sessionId);
  assert.equal(r.store.listSessions(f.workspace).length, 1);
  assert.equal(r.store.latestSequence(), 2);
  assert.equal(r.store.bindings.latest(sessionId)?.head, "second");
  assert.equal(f.agent.turnStarts + f.agent.threadStarts, 0);
});

test("rename changes only preview; append imports once, divergence and archive preserve local history", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const message = (id: string) => ({
    id,
    status: "completed",
    items: [{ type: "agentMessage", text: id }],
  });
  const row = {
    id: "external",
    cwd: f.workspace,
    source: "cli",
    ephemeral: false,
    status: { type: "idle" },
    name: "original",
    archived: false,
    updatedAt: 17,
    turns: [message("first")],
  };
  let reads = 0;
  f.agent.history = new NativeHistory(f.workspace, async (method) => {
    if (method === "thread/list")
      return { id: 1, result: { data: [row, row] } };
    assert.equal(method, "thread/read");
    reads++;
    return { id: 2, result: { thread: row } };
  });
  assert.deepEqual((await r.send(list)).nativeHistory, [
    { nativeId: "external", title: "original", updatedAt: 17 },
  ]);
  const { sessionId } = await r.send(select);
  assert(sessionId);
  row.name = "renamed";
  assert.equal((await r.send(list)).nativeHistory?.[0]?.title, "renamed");
  assert.equal((await r.send(select)).sessionId, sessionId);
  assert.equal(r.store.latestSequence(), 1);
  row.turns.push(message("second"));
  for (let i = 0; i < 2; i++)
    assert.equal((await r.send(select)).sessionId, sessionId);
  const events = r.store.listEvents(sessionId, 0).events;
  assert.deepEqual(
    events.map((e) => e.payload.messages),
    [
      [{ role: "assistant", text: "first" }],
      [{ role: "assistant", text: "second" }],
    ],
  );
  row.turns = [message("fork")];
  assert.equal((await r.send(select)).error?.code, "native_diverged");
  row.archived = true;
  const page = await r.send(list);
  assert.deepEqual(page.nativeHistory, []);
  assert.equal(page.nativeHistoryTruncated, false);
  assert.equal((await r.send(select)).error?.code, "session_scope_mismatch");
  assert.equal(reads, 5);
  assert.equal(r.store.listSessions(f.workspace).length, 1);
  assert.equal(r.store.bindings.latest(sessionId)?.head, "second");
  assert.deepEqual(r.store.listEvents(sessionId, 0).events, events);
  assert.equal(f.agent.turnStarts + f.agent.threadStarts, 0);
});

test("preview and import reject stale instances and lost capabilities before returning titles or committing", async (t) => {
  for (const phase of [
    "before",
    "preview",
    "between",
    "paging",
    "list",
    "read",
    "reject",
    "capability",
  ]) {
    const f = setup();
    t.after(f.cleanup);
    const r = f.launch();
    t.after(() => r.close());
    const { agent } = f;
    let lists = 0,
      reads = 0;
    const switchAgent = () => {
      agent.providerInstanceId = "codex:other";
    };
    agent.history = new NativeHistory(f.workspace, async (method) => {
      const row = {
        id: "external",
        name: "not for other instance",
        cwd: f.workspace,
        source: "cli",
        ephemeral: false,
        status: { type: "idle" },
        updatedAt: 1,
      };
      if (method === "thread/list") {
        lists++;
        if (["preview", "list", "paging"].includes(phase)) switchAgent();
        return {
          id: 1,
          result: {
            data: [row],
            nextCursor: phase === "paging" ? "two" : null,
          },
        };
      }
      reads++;
      if (phase === "capability") agent.identity.version = "unknown";
      else switchAgent();
      if (phase === "reject") throw new Error("late refusal");
      return {
        id: 2,
        result: {
          thread: {
            ...row,
            turns: [
              {
                id: "turn",
                status: "completed",
                items: [{ type: "agentMessage", text: "old" }],
              },
            ],
          },
        },
      };
    });
    if (phase === "between")
      assert.equal((await r.send(list)).nativeHistory?.length, 1);
    if (phase === "before" || phase === "between") switchAgent();
    const result = await r.send(
      ["preview", "before", "paging"].includes(phase) ? list : select,
    );
    assert.equal(result.error?.code, "binding_changed", phase);
    assert.equal(result.nativeHistory, undefined);
    assert.equal(lists, phase === "before" ? 0 : 1);
    assert.equal(
      reads,
      ["reject", "capability", "read"].includes(phase) ? 1 : 0,
    );
    assert.equal(r.store.latestSequence(), 0);
    assert.equal(r.store.listSessions(f.workspace).length, 0);
    assert.equal(agent.turnStarts + agent.threadStarts, 0);
  }
});
