import test from "node:test";
import assert from "node:assert/strict";
import {
  isCoraxCommand,
  isCoraxCommandResultEnvelope,
  type SessionSummary,
  type SessionShelf,
  type OrganizationAction,
  type SessionCursor,
} from "@corax/protocol";
import { setup } from "./fixtures/continuity.js";

test("session library: pinned and archived conversations do not consume recent slots, marks survive reopen, CAS and thread isolation", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  for (let i = 0; i < 9; i++) {
    const { sessionId } = await r.send({
      type: "session.create",
      historySource: "corax",
    });
    assert(sessionId);
    assert(
      (await r.send({ type: "session.rename", sessionId, title: `topic ${i}` }))
        .ok,
    );
  }
  async function list(shelf: SessionShelf, before?: SessionCursor, limit = 5) {
    const command = {
      type: "session.list",
      includeTitles: true,
      shelf,
      page: { limit, ...(before ? { before } : {}) },
    } as const;
    assert(isCoraxCommand(command));
    const result = await r.send(command);
    assert(result.ok && result.sessions, JSON.stringify(result.error));
    assert(
      isCoraxCommandResultEnvelope({
        version: 1,
        kind: "result",
        requestId: "test",
        ...result,
      }),
    );
    return { ...result, sessions: result.sessions };
  }
  const mark = async (row: SessionSummary, action: OrganizationAction) => {
    const command = {
      type: "desk.action",
      request: {
        kind: "organize",
        action,
        group: row.id,
        thread: row.threadId,
        revision: row.marks!.revision,
      },
    } as const;
    assert(isCoraxCommand(command));
    return r.send(command);
  };
  const all = (await list("recent", undefined, 10)).sessions;
  assert.equal(all.length, 9);
  assert.equal(
    (await mark({ ...all[8], threadId: all[0].threadId }, "pin")).error?.code,
    "desk_scope",
  );
  assert((await mark(all[8], "pin")).ok);
  assert.equal((await mark(all[8], "favorite")).error?.code, "desk_conflict");
  assert((await mark(all[0], "pin")).ok);
  assert((await mark(all[1], "archive")).ok);
  const first = await list("recent");
  assert.deepEqual(
    first.sessions.map((s) => s.id),
    all.slice(2, 7).map((s) => s.id),
  );
  assert.deepEqual(
    first.pinnedSessions?.map((s) => s.id),
    [all[0].id, all[8].id],
  );
  assert.deepEqual(
    (await list("recent", first.nextSessionCursor)).sessions.map((s) => s.id),
    [all[7].id],
  );
  assert((await mark(first.pinnedSessions![1], "favorite")).ok);
  r.close();
  r = f.launch();
  const star = (await list("favorites")).sessions[0];
  assert.equal(star.title, all[8].title);
  assert(star.marks?.pinned);
  assert((await mark(star, "archive")).ok);
  assert.equal((await list("favorites")).sessions.length, 0);
  const archived = await list("archived", undefined, 1);
  assert(archived.nextSessionCursor);
  const old = (await list("archived", archived.nextSessionCursor)).sessions[0];
  assert.equal(old.id, star.id);
  assert(!old.marks?.pinned);
  assert((await mark(old, "restore")).ok);
  const restored = (await list("favorites")).sessions[0];
  assert.equal(restored.updatedAt, star.updatedAt);
  assert.equal(restored.threadId, star.threadId);
  assert((await mark(restored, "unfavorite")).ok);
  assert.equal((await list("favorites")).sessions.length, 0);
  assert((await mark(first.pinnedSessions![0], "unpin")).ok);
  assert.deepEqual((await list("recent")).pinnedSessions, []);
  const legacy = await r.send({ type: "session.list" });
  assert(legacy.sessions);
  assert(legacy.sessions.every((s) => !s.marks));
  assert.equal(legacy.sessions.length, 9);
  assert.equal(f.agent.turnStarts, 0);
});

test("archive refuses active and queued work and retains the original transcript", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId: group, threadId: thread } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(group && thread);
  const request = {
    kind: "organize",
    action: "archive",
    group,
    thread,
    revision: 0,
  } as const;
  const archive = () => r.send({ type: "desk.action", request });
  const { turnId } = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId: group,
    messageId: "question",
    text: "keep the transcript",
  });
  assert(turnId);
  assert.equal((await archive()).error?.code, "desk_busy");
  r.finish(r.store.bindings.latest(group)!.nativeId, turnId);
  r.store.desk.save(group, 0, [
    { id: "next", text: "pending", materials: [], target: "codex" },
  ]);
  assert.equal((await archive()).error?.code, "desk_busy");
  r.store.desk.save(group, 1, []);
  const search = () => r.send({ type: "session.search", query: "transcript" });
  assert.equal((await search()).messageSearch?.hits.length, 1);
  assert((await archive()).ok);
  assert.equal((await search()).messageSearch?.hits.length, 0);
  const open = () =>
    r.send({
      type: "session.open",
      sessionId: group,
      historySource: "corax",
      includeTitle: true,
    });
  assert.equal((await open()).error?.code, "session_not_found");
  assert(
    (
      await r.send({
        type: "desk.action",
        request: { ...request, action: "restore", revision: 1 },
      })
    ).ok,
  );
  assert.equal((await open()).openedSession?.marks?.revision, 2);
  assert.equal((await search()).messageSearch?.hits.length, 1);
  assert.equal(
    r.store.transcriptPage(f.workspace, group, thread).messages[0].text,
    "keep the transcript",
  );
  assert(
    !isCoraxCommand({
      type: "desk.action",
      request: { ...request, action: "delete" },
    }),
  );
  assert(
    !isCoraxCommand({
      type: "session.list",
      shelf: "raw",
      includeTitles: true,
      page: { limit: 5 },
    }),
  );
});

test("local draft and reading survive restart, only completed public answers count as unread", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const { sessionId: group, threadId: thread } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(group && thread);
  const owner = { group, thread };
  const request = (request: import("@corax/protocol").DeskRequest) =>
    r.send({ type: "desk.action", request });
  const list = async () =>
    (
      await r.send({
        type: "session.list",
        page: { limit: 5 },
        shelf: "recent",
        includeTitles: true,
      })
    ).sessions![0];
  const draft = {
    kind: "draft",
    ...owner,
    text: "  unsent\nidea ",
    revision: 0,
  } as const;
  assert((await request(draft)).ok);
  assert.equal((await request(draft)).error?.code, "desk_conflict");
  assert.equal(
    (await request({ ...draft, thread: "wrong" })).error?.code,
    "desk_scope",
  );
  const point = { id: "question", offset: -15.5 };
  assert(
    (
      await request({
        kind: "reading",
        ...owner,
        state: { point, seen: r.store.latestSequence() },
      })
    ).ok,
  );
  const { turnId } = await r.send({
    type: "turn.send",
    sessionId: group,
    historySource: "corax",
    messageId: "question",
    text: "Hello",
  });
  assert(turnId);
  const threadId = r.store.bindings.latest(group)!.nativeId;
  r.notify("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "a",
    delta: "reply",
  });
  assert(!(await list()).unreadSeq);
  r.finish(threadId, turnId);
  r.close();
  r = f.launch();
  const row = await list();
  assert(row.hasDraft && row.unreadSeq);
  const unread = () =>
    r.store.listSessions(f.workspace, { limit: 5 }, "outcomes");
  assert.deepEqual(unread()[0].inbox, {
    kind: "unread",
    ref: String(row.unreadSeq),
    total: 1,
  });
  assert(!JSON.stringify(row).includes("unsent"));
  const load = async () =>
    (await request({ kind: "resumeState", ...owner })).desk;
  const saved = await load();
  assert(saved?.kind === "resumeState");
  assert.equal(saved.text, draft.text);
  assert.deepEqual(saved.state.point, point);
  assert(
    (
      await request({
        kind: "reading",
        ...owner,
        state: { point: null, seen: row.unreadSeq },
      })
    ).ok,
  );
  assert(!(await list()).unreadSeq);
  assert.deepEqual(unread(), []);
  const sensitive = await request({
    ...draft,
    revision: 1,
    text: "pass" + "word: example",
  });
  assert(sensitive.desk?.kind === "draft" && !sensitive.desk.stored);
  assert(!(await list()).hasDraft);
  const cleared = await load();
  assert(cleared?.kind === "resumeState" && !cleared.text);
  assert(
    !isCoraxCommand({
      type: "desk.action",
      request: {
        kind: "reading",
        ...owner,
        state: { point: { ...point, offset: NaN }, seen: 0 },
      },
    }),
  );
  assert.equal(f.agent.turnStarts, 1);
});

test("a first reply completed before the first viewport is mounted is unread", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const { sessionId, threadId: thread } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId && thread);
  const { turnId } = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId,
    text: "first question",
    messageId: "first",
  });
  assert(turnId);
  const threadId = r.store.bindings.latest(sessionId)!.nativeId;
  r.notify("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "first",
    delta: "first answer",
  });
  r.finish(threadId, turnId);
  const row = r.store.listSessions(f.workspace, { limit: 5 }, "recent")[0];
  assert(row.unreadSeq);
  const reading = {
    kind: "reading",
    group: sessionId,
    thread,
    state: { point: null, seen: row.unreadSeq },
  } as const;
  assert((await r.send({ type: "desk.action", request: reading })).ok);
  assert(
    (
      await r.send({
        type: "desk.action",
        request: { ...reading, state: { point: null, seen: 0 } },
      })
    ).ok,
  );
  assert(
    !r.store.listSessions(f.workspace, { limit: 5 }, "recent")[0].unreadSeq,
  );
});

test("board summary is opt-in, tied to a recorded turn and contains no message data", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const runner = f.launch();
  t.after(runner.close);
  const { sessionId } = await runner.send({
    type: "session.create",
    historySource: "corax",
  });
  assert.ok(sessionId);
  const { turnId } = await runner.send({
    type: "turn.send",
    historySource: "corax",
    sessionId,
    text: "private body",
    messageId: "board-first",
  });
  assert.ok(turnId);
  const request = {
    type: "session.list",
    shelf: "recent",
    includeRuns: true,
    includeTitles: true,
    page: { limit: 5 },
  } as const;
  assert.ok(isCoraxCommand(request));
  assert.ok(!isCoraxCommand({ ...request, shelf: "archived" }));
  assert.equal(
    (await runner.send(request)).sessions?.[0].boardRun?.state,
    "unknown",
  );
  runner.finish(runner.store.bindings.latest(sessionId)!.nativeId, turnId);
  const result = await runner.send(request);
  const run = result.sessions?.[0].boardRun;
  assert.equal(run?.state, "completed");
  assert.equal(run?.turn, turnId);
  assert.ok(run && !JSON.stringify(run).includes("private body"));
  assert.ok(
    isCoraxCommandResultEnvelope({
      version: 1,
      kind: "result",
      requestId: "test",
      ...result,
    }),
  );
  assert.ok(
    !isCoraxCommandResultEnvelope({
      version: 1,
      kind: "result",
      requestId: "test",
      ...result,
      sessions: [{ ...result.sessions![0], boardRun: { ...run, extra: true } }],
    }),
  );
  assert.equal(
    (await runner.send({ type: "session.list" })).sessions?.[0].boardRun,
    undefined,
  );
});
