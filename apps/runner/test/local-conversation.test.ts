import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { questionTitle } from "../src/persistence/question-title.js";
import { setup } from "./fixtures/continuity.js";
import { publicHistory } from "../src/context/public-history.js";
import { previewHandoff } from "../src/server/handoff.js";
import { LegacyApiProviders } from "./fixtures/legacy-api.js";
import { remoteRef } from "@corax/protocol";
import { randomUUID } from "node:crypto";
import type { CodexAppServerPort } from "../src/codex/app-server.js";

test("Corax owns create, reopen, stop and cold continuation without native history RPCs", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let reads = 0;
  for (const name of ["list", "read", "resume"] as const)
    t.mock.method(f.agent.history, name, async () => {
      reads++;
      throw new Error("native_history_forbidden");
    });
  t.mock.method(f.agent, "matchesThreadWorkspace", async () => {
    reads++;
    throw new Error("native_history_forbidden");
  });
  let r = f.launch();
  const created = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  const { sessionId, threadId } = created;
  assert(sessionId && threadId);
  assert.equal(f.agent.threadStarts, 0);
  const command = {
    type: "turn.send",
    historySource: "corax",
    sessionId,
    text: "Keep the user constraint ZEBRA",
    messageId: "local-first",
  } as const;
  const first = await r.send(command);
  assert(first.turnId, JSON.stringify(first));
  const carrier = r.store.bindings.latest(sessionId)!;
  assert.notEqual(carrier.nativeId, threadId);
  assert.equal(carrier.persistence, "persistent");
  r.notify("item/agentMessage/delta", {
    threadId: carrier.nativeId,
    turnId: first.turnId,
    itemId: "answer",
    delta: "first result",
  });
  r.finish(carrier.nativeId, first.turnId);
  const second = await r.send({
    ...command,
    text: "Keep unfinished requirement TIGER",
    messageId: "local-second",
  });
  assert(second.turnId);
  assert.equal(f.agent.threadStarts, 1);
  assert((await r.send({ type: "turn.interrupt", sessionId })).ok);
  r.finish(carrier.nativeId, second.turnId, "interrupted");
  r.close();
  r = f.launch();
  t.after(r.close);
  const open = await r.send({
    type: "session.open",
    sessionId,
    historySource: "corax",
  });
  assert.equal(open.continuation, "local");
  assert.equal(open.readOnly, false);
  const listed = await r.send({ type: "session.list" });
  assert.deepEqual(
    listed.sessions?.map((session) => session.id),
    [sessionId],
  );
  assert(
    (
      await r.send({
        type: "session.replay",
        historySource: "corax",
        sessionId,
        lastSeq: 0,
      })
    ).ok,
  );
  assert.equal((await r.send(command)).turnId, first.turnId);
  assert.equal(f.agent.threadStarts, 1);
  const third = await r.send({
    ...command,
    text: "continue locally",
    messageId: "local-third",
  });
  assert(third.turnId, JSON.stringify(third));
  assert.equal(third.threadId, threadId);
  assert.match(f.agent.prompts[2], /ZEBRA/);
  assert.match(f.agent.prompts[2], /TIGER/);
  assert.equal(f.agent.threadStarts, 2);
  assert.equal(reads, 0);
  assert.equal(r.store.listSessions(f.workspace).length, 1);
});

test("Corax transcript pages read local public messages with an exclusive cursor", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const created = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(created.sessionId && created.threadId);
  const sessionId = created.sessionId;
  const threadId = created.threadId;
  for (let index = 0; index < 35; index++) {
    const sent = await r.send({
      type: "turn.send",
      historySource: "corax",
      sessionId,
      text: `question-${index}`,
      messageId: `message-${index}`,
    });
    assert(sent.turnId);
    const carrier = r.store.bindings.latest(sessionId)!.nativeId;
    r.notify("item/agentMessage/delta", {
      threadId: carrier,
      turnId: sent.turnId,
      itemId: `answer-${index}`,
      delta: `answer-${index}`,
    });
    r.finish(carrier, sent.turnId);
  }
  const first = await r.send({
    type: "session.transcript",
    sessionId,
    threadId,
  });
  assert(first.ok && first.transcript);
  assert.equal(first.transcript.complete, false);
  assert(first.transcript.beforeSeq);
  assert(
    first.transcript.messages.some((message) => message.text === "question-34"),
  );
  const older = await r.send({
    type: "session.transcript",
    sessionId,
    threadId,
    beforeSeq: first.transcript.beforeSeq,
  });
  assert(older.ok && older.transcript);
  assert(
    older.transcript.messages.some((message) => message.text === "question-0"),
  );
  assert(
    !older.transcript.messages.some(
      (message) => message.text === "question-34",
    ),
  );
  assert.equal(
    (
      await r.send({
        type: "session.transcript",
        sessionId,
        threadId,
        beforeSeq: 999999,
      })
    ).error?.code,
    "history_unavailable",
  );
});

test("session.list maps persistence failures to a stable history error", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  t.mock.method(r.store, "listSessions", () => {
    throw new Error("sqlite_corrupt");
  });

  const result = await r.send({ type: "session.list" });
  assert.equal(result.ok, false);
  assert.equal(result.error?.code, "history_unavailable");
  assert.equal(result.error?.message, "Corax session history unavailable");
});

test("session titles are scoped, persisted, opt-in in list responses, and survive reopen", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  const created = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(created.sessionId && created.threadId);
  const title = "分析项目可用性差距";
  assert.equal(
    r.store.renameSession!(
      f.workspace,
      created.sessionId,
      "wrong-thread",
      title,
    ),
    false,
  );
  const renamed = await r.send({
    type: "session.rename",
    sessionId: created.sessionId,
    title,
  });
  assert.equal(renamed.ok, true);
  assert.equal(renamed.sessionTitle, title);
  const openedWithoutTitle = await r.send({
    type: "session.open",
    sessionId: created.sessionId,
    historySource: "corax",
  });
  assert.equal(openedWithoutTitle.openedSession?.title, undefined);
  assert.equal("title" in (openedWithoutTitle.openedSession ?? {}), false);
  const openedWithTitle = await r.send({
    type: "session.open",
    sessionId: created.sessionId,
    historySource: "corax",
    includeTitle: true,
  });
  assert.equal(openedWithTitle.openedSession?.title, title);
  const legacyList = await r.send({ type: "session.list" });
  assert.equal(legacyList.sessions?.[0]?.title, undefined);
  const titledList = await r.send({
    type: "session.list",
    includeTitles: true,
  });
  assert.equal(titledList.sessions?.[0]?.title, title);
  r.close();
  r = f.launch();
  t.after(r.close);
  assert.equal(
    (await r.send({ type: "session.list", includeTitles: true })).sessions?.[0]
      ?.title,
    title,
  );
});

test("a completed first public turn creates a cleaned title without overriding an earlier rename", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);

  const automatic = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(automatic.sessionId);
  const sent = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId: automatic.sessionId,
    text: "Inspect\r\n\u202e workspace",
    messageId: "title-auto-first",
  });
  assert(sent.turnId);
  assert.equal(
    (await r.send({ type: "session.list", includeTitles: true })).sessions?.[0]
      ?.title,
    "Inspect workspace",
  );
  const carrier = r.store.bindings.latest(automatic.sessionId)!.nativeId;
  r.notify("turn/completed", {
    threadId: carrier,
    turn: {
      id: sent.turnId,
      status: "completed",
      items: [
        { type: "userMessage", text: "Inspect\r\n\u202e workspace" },
        { type: "agentMessage", text: "I inspected the project." },
      ],
    },
  });
  assert.equal(
    r.store.findSession(f.workspace, automatic.sessionId)?.title,
    "Inspect workspace",
  );

  const manual = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(manual.sessionId);
  const second = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId: manual.sessionId,
    text: "First question for renamed session",
    messageId: "title-manual-first",
  });
  assert(second.turnId);
  const manualTitle = "用户自己的标题";
  assert(
    (
      await r.send({
        type: "session.rename",
        sessionId: manual.sessionId,
        title: manualTitle,
      })
    ).ok,
  );
  const secondCarrier = r.store.bindings.latest(manual.sessionId)!.nativeId;
  r.notify("turn/completed", {
    threadId: secondCarrier,
    turn: {
      id: second.turnId,
      status: "completed",
      items: [
        { type: "userMessage", text: "First question for renamed session" },
        { type: "agentMessage", text: "The session title stays yours." },
      ],
    },
  });
  assert.equal(
    r.store.findSession(f.workspace, manual.sessionId)?.title,
    manualTitle,
  );
});

test("unknown carrier creation is never retried, including after restart", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  const { sessionId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId);
  const start = t.mock.method(f.agent, "startThread", async () => {
    throw new Error("lost thread/start reply");
  });
  const command = {
    type: "turn.send",
    sessionId,
    historySource: "corax",
    text: "must not dispatch twice",
    messageId: "uncertain",
  } as const;
  assert.equal((await r.send(command)).error?.code, "session_create_uncertain");
  assert.equal((await r.send(command)).ok, false);
  r.close();
  r = f.launch();
  t.after(r.close);
  assert.equal((await r.send(command)).error?.code, "turn_state_unknown");
  assert.equal(start.mock.callCount(), 1);
  assert.equal(f.agent.turnStarts, 0);
});

test("a new local conversation can orchestrate with its catalog default before it has a native carrier", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  f.agent.models = [
    { id: "mock", name: "Default fixture", isDefault: true, efforts: [] },
  ];
  const port: CodexAppServerPort = f.agent;
  port.threadModel = (id) => (id.startsWith("thread-") ? "mock" : undefined);
  const r = f.launch();
  t.after(r.close);
  const { sessionId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId);
  assert.equal(f.agent.threadStarts, 0);
  const sent = await r.send({
    type: "turn.send",
    sessionId,
    historySource: "corax",
    text: "/corax orchestrate independently inspect this project",
    messageId: "local-orchestrate",
  });
  assert(sent.turnId, JSON.stringify(sent));
  assert.equal(f.agent.threadStarts, 1);
});

test("workspace history pages reach conversations beyond 128 with stable ties and direct reopen", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  for (let i = 0; i < 145; i++) {
    const id = `local-${i.toString().padStart(3, "0")}`;
    r.store.saveSession({
      id,
      threadId: `thread-${id}`,
      workspace: f.workspace,
      status: "idle",
      createdAt: "2026-12-25T00:00:00.000Z",
      updatedAt: "2026-12-25T00:00:00.000Z",
      contextSnapshot: {},
    });
  }
  const ids: string[] = [];
  let before;
  do {
    const page = await r.send({
      type: "session.list",
      page: { limit: 5, ...(before ? { before } : {}) },
    });
    assert(page.ok);
    assert.equal(page.sessions?.length, 5);
    ids.push(...page.sessions!.map((s) => s.id));
    before = page.nextSessionCursor;
  } while (before);
  assert.equal(new Set(ids).size, 145);
  assert.equal(ids[0], "local-144");
  assert.equal(ids.at(-1), "local-000");
  const open = await r.send({
    type: "session.open",
    sessionId: "local-000",
    historySource: "corax",
  });
  assert.equal(open.continuation, "local");
  assert.deepEqual(
    open.openedSession,
    r.store.findSession(f.workspace, "local-000"),
  );
  assert.equal(open.openedSession?.id, "local-000");
  assert.equal(
    publicHistory(r.store, "local-000", "thread-local-000", "local").content,
    "",
  );
});

test("the selected API model creates no native thread and API → native → API → native retains local context", async (t) => {
  let key: string | undefined;
  const prompts: string[] = [];
  const f = setup(
    (path) =>
      new LegacyApiProviders(
        path,
        () => ({
          getPassword: () => key ?? null,
          setPassword: (value) => {
            key = value;
          },
          deletePassword: () => false,
        }),
        async (url, init) => {
          if (String(url).endsWith("/models"))
            return Response.json({ data: [{ id: "reader" }] });
          prompts.push(String(init?.body));
          return Response.json({
            choices: [
              {
                finish_reason: "stop",
                message: { content: "API result OTTER" },
              },
            ],
          });
        },
      ),
  );
  t.after(f.cleanup);
  let r = f.launch();
  const settings = await r.send({
    type: "provider.manage",
    action: "save",
    name: "Reader",
    baseUrl: "https://fixture.invalid/v1",
    key: randomUUID(),
  });
  assert(settings.providers);
  const target = remoteRef(settings.providers.providers[0].id, "reader");
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId && threadId);
  const command = {
    type: "turn.send",
    historySource: "corax",
    sessionId,
    messageId: "api-first",
    main: target,
    text: "remember WALRUS",
  } as const;
  const first = await r.send(command);
  assert(first.turnId);
  for (
    let i = 0;
    i < 30 && r.store.findSession(f.workspace, sessionId)?.status !== "idle";
    i++
  )
    await new Promise((resolve) => setImmediate(resolve));
  assert.equal(f.agent.threadStarts, 0);
  r.close();
  r = f.launch();
  t.after(r.close);
  const switchTo = async (main: string, text: string, messageId: string) => {
    const preview = await r.send({
      type: "agent.handoff",
      historySource: "corax",
      sessionId,
      target: main,
    });
    assert(preview.handoff);
    assert.match(preview.handoff.summary, /WALRUS/);
    return r.send({
      ...command,
      main,
      text,
      messageId,
      handoff: preview.handoff.digest,
    });
  };
  const native = await switchTo(
    "codex",
    "native requirement PANDA",
    "native-second",
  );
  assert(native.turnId, JSON.stringify(native));
  assert.match(f.agent.prompts[0], /OTTER/);
  r.finish(r.store.bindings.latest(sessionId)!.nativeId, native.turnId);
  const api = await switchTo(target, "api requirement KOALA", "api-third");
  assert(api.turnId);
  for (
    let i = 0;
    i < 30 && r.store.findSession(f.workspace, sessionId)?.status !== "idle";
    i++
  )
    await new Promise((resolve) => setImmediate(resolve));
  assert.match(prompts[1], /PANDA/);
  // A local session returns on a fresh carrier even when an older caller
  // leaves the optional source off a command. It cannot reuse PANDA implicitly.
  const implicit = await r.send({
    type: "agent.handoff",
    sessionId,
    target: "codex",
  });
  const explicit = await r.send({
    type: "agent.handoff",
    sessionId,
    target: "codex",
    historySource: "corax",
  });
  assert(implicit.handoff && explicit.handoff);
  assert.match(implicit.handoff.summary, /PANDA/);
  assert.deepEqual(implicit.handoff, explicit.handoff);
  const clipped = previewHandoff(r.store, f.workspace, sessionId, "codex");
  assert.doesNotMatch(clipped.summary, /PANDA/);
  const next = {
    type: "turn.send",
    sessionId,
    text: "continue",
    messageId: "native-fourth",
    main: "codex",
  } as const;
  assert.equal((await r.send(next)).error?.code, "handoff_required");
  assert.equal(
    (await r.send({ ...next, handoff: clipped.digest })).error?.code,
    "binding_changed",
  );
  assert.equal(f.agent.threadStarts, 1);
  const request = { ...next, handoff: explicit.handoff.digest };
  const back = await r.send(request);
  assert(back.turnId, JSON.stringify(back));
  assert.equal(back.threadId, threadId);
  assert.match(f.agent.prompts[1], /KOALA/);
  assert.match(f.agent.prompts[1], /PANDA/);
  assert.equal((await r.send(request)).turnId, back.turnId);
  assert.equal(f.agent.prompts.length, 2);
  assert.deepEqual(f.agent.resumes, []);
  assert.equal(f.agent.threadStarts, 2);
  assert.equal(r.store.listSessions(f.workspace).length, 1);
});

test("first question remains the label through interruption, follow-up and a cold open of untitled legacy history", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId && threadId);
  const question = "为什么启动后看不到项目？";
  for (const [messageId, text] of [
    ["first", question + " 请先分析。"],
    ["second", "继续检查设置"],
  ]) {
    const result = await r.send({
      type: "turn.send",
      historySource: "corax",
      sessionId,
      messageId,
      text,
    });
    assert(result.turnId);
    assert.equal(r.store.findSession(f.workspace, sessionId)?.title, question);
    r.finish(
      r.store.bindings.latest(sessionId)!.nativeId,
      result.turnId,
      messageId === "first" ? "interrupted" : "completed",
    );
  }
  const path = r.store.path;
  r.close();
  const db = new DatabaseSync(path);
  try {
    assert.equal(
      db
        .prepare("SELECT title FROM conversation WHERE conversation_id=?")
        .get(sessionId)?.title,
      question,
    );
    db.prepare(
      "UPDATE conversation SET title=NULL,title_origin=NULL WHERE conversation_id=?",
    ).run(sessionId);
  } finally {
    db.close();
  }
  r = f.launch();
  t.after(r.close);
  const list = await r.send({
    type: "session.list",
    includeTitles: true,
    page: { limit: 5 },
  });
  assert.equal(list.sessions?.[0]?.title, question);
  assert.equal(
    (
      await r.send({
        type: "session.open",
        historySource: "corax",
        sessionId,
        includeTitle: true,
      })
    ).openedSession?.title,
    question,
  );
  assert.equal(
    (await r.send({ type: "session.list" })).sessions?.[0]?.title,
    undefined,
  );
});

test("question labels abbreviate and redact without exposing internal prompts", () => {
  assert.equal(
    questionTitle(" /plan 检查历史记录。再看别的"),
    "检查历史记录。",
  );
  assert.equal(
    questionTitle("你".repeat(30) + "👩‍💻" + "之后"),
    "你".repeat(30) + "👩‍💻…",
  );
  assert.equal(
    questionTitle("You are the read-only Corax planner. internal"),
    undefined,
  );
  assert.equal(
    questionTitle("inspect token: private-value"),
    "inspect token: [REDACTED]",
  );
});
