import assert from "node:assert/strict";
import test from "node:test";
import { defaultPolicy } from "@corax/protocol";
import type { CodexAppServerPort } from "../src/codex/app-server.js";
import { decodeModels } from "../src/codex/models.js";
import { NativeHistory } from "../src/codex/native-history.js";
import { ThreadOwnership } from "../src/codex/thread-ownership.js";
import { setup } from "./fixtures/continuity.js";
import { read } from "./fixtures/executor-choice.js";

test("only the live native owner can report model and effort, without restoring on read", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const port: CodexAppServerPort = f.agent;
  let model: string | undefined = "outside-catalog";
  port.threadModel = (id) => (id === "external" ? model : "other");
  port.threadEffort = (id) => (id === "external" ? "medium" : undefined);
  const r = f.launch();
  t.after(() => r.close());
  const { sessionId } = await r.send({
    type: "history.import",
    nativeId: "external",
  });
  assert(sessionId);
  const status = () => r.send({ type: "session.status", sessionId });
  assert.equal((await status()).error?.code, "session_not_found");
  assert.equal(f.agent.resumes.length, 0);
  const first = await r.send({
    type: "turn.send",
    sessionId,
    text: "continue",
  });
  assert(first.turnId);
  r.finish("external", first.turnId);
  const other = await r.send({ type: "session.create" });
  assert(other.sessionId);
  const seq = r.store.latestSequence();
  const live = await status();
  assert.equal(live.sessionId, sessionId);
  assert.equal(live.threadId, first.threadId);
  assert.notEqual(live.threadId, "external");
  assert.deepEqual(live.nativeSelection, { id: model, effort: "medium" });
  assert.deepEqual(
    (await r.send({ type: "session.status", sessionId: other.sessionId }))
      .nativeSelection,
    { id: "other" },
  );
  f.agent.providerInstanceId = "codex:changed";
  assert.equal((await status()).nativeSelection, undefined);
  f.agent.providerInstanceId = "codex:test";
  for (model of [undefined, "remote:foreign", "api:deepseek"]) {
    assert.equal((await status()).nativeSelection, undefined);
  }
  assert.equal(r.store.latestSequence(), seq);
  assert.equal(f.agent.resumes.length, 1);
  assert.equal(f.agent.prompts.length, 1);
});

test("an unconfirmed turn hides the model and the corresponding memory scope together", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const port: CodexAppServerPort = f.agent;
  port.threadModel = () => "registered";
  const r = f.launch();
  t.after(() => r.close());
  const { sessionId } = await r.send({ type: "session.create" });
  assert(sessionId);
  const status = () => r.send({ type: "session.status", sessionId });
  const scope = { native: true as const, sessionId };
  const list = () => r.send({ type: "memory.list", ...scope });
  const proposal = await r.send({
    type: "memory.propose",
    ...scope,
    scope: "execution",
    key: "style",
    value: "brief",
    days: 1,
  });
  const id = proposal.memories?.[0]?.id;
  assert(id);
  assert.equal((await status()).nativeSelection?.id, "registered");
  assert.equal((await list()).memories?.[0]?.id, id);
  f.agent.failStartTurn = "before_accept";
  const send = await r.send({ type: "turn.send", sessionId, text: "hello" });
  assert.equal(send.error?.code, "turn_start_uncertain");
  const unknown = await status();
  assert("status" in unknown);
  assert.equal(unknown.status, "start_unknown");
  assert.equal(unknown.nativeSelection, undefined);
  assert.deepEqual((await list()).memories, []);
  assert.equal(
    (await r.send({ type: "memory.confirm", ...scope, id })).error?.code,
    "memory_refused",
  );
  assert.equal(f.agent.turnStarts, 1);
});

test("resume updates only a verified main thread and clears a missing model", async () => {
  const owned = new ThreadOwnership();
  let diverge = false,
    missingItems = false,
    model: unknown = "fresh";
  const row = {
    id: "native",
    ephemeral: false,
    source: "cli",
    cwd: process.cwd(),
    status: { type: "idle" },
  };
  const history = new NativeHistory(
    process.cwd(),
    async (method) => ({
      id: 1,
      result:
        method === "thread/list"
          ? { data: [row], nextCursor: null }
          : {
              cwd: process.cwd(),
              approvalPolicy: "on-request",
              sandbox: { type: "readOnly" },
              model,
              thread: {
                ...row,
                turns: [
                  {
                    id: diverge && method === "thread/resume" ? "bad" : "first",
                    status: "completed",
                    items: missingItems ? undefined : [],
                  },
                  { id: "head", status: "completed", items: [] },
                ],
              },
            },
    }),
    owned.resume.bind(owned),
  );
  await history.resume("native", "head");
  assert.equal(owned.threadModel("native"), "fresh");
  diverge = true;
  model = "foreign";
  await assert.rejects(history.resume("native", "head"), /native_diverged/);
  assert.equal(owned.threadModel("native"), "fresh");
  assert.throws(
    () => owned.acceptTurn("native", "first", "late"),
    /codex_protocol_error/,
  );
  assert.equal(owned.threadModel("native"), "fresh");
  diverge = false;
  missingItems = true;
  await assert.rejects(history.resume("native", "head"), /native_unknown/);
  assert.equal(owned.threadModel("native"), "fresh");
  missingItems = false;
  for (const value of [
    undefined,
    "remote:other",
    "api:deepseek",
    "bad value",
  ]) {
    model = value;
    await history.resume("native", "head");
    assert.equal(owned.threadModel("native"), undefined);
    assert.deepEqual(
      decodeModels(
        [{ model, displayName: "Fake", supportedReasoningEfforts: [] }],
        true,
      ),
      [],
    );
  }
});

test("A/B/A uses the active native model for chat and both proposal roles, not a catalog default", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const port: CodexAppServerPort = f.agent;
  const models = new Map<string, string>();
  port.threadModel = (id) => models.get(id);
  port.generateInThread = async () => {
    throw new Error("unexpected_dispatch");
  };
  f.agent.models = [
    { id: "catalog", name: "Catalog", isDefault: true, efforts: [] },
    // After the main thread changes, its old worker model is still selectable.
    { id: "first", name: "First", isDefault: false, efforts: [] },
  ];
  const r = f.launch();
  t.after(() => r.close());
  assert(
    (
      await r.send({
        type: "policy.set",
        policy: {
          ...defaultPolicy,
          mode: "manual",
          participation: "adaptive",
          report: "manual",
        },
      })
    ).ok,
  );
  const create = async (model?: string) => {
    const { sessionId, threadId } = await r.send({ type: "session.create" });
    assert(sessionId && threadId);
    if (model) models.set(threadId, model);
    return { sessionId, threadId, model };
  };
  const a = await create("first"),
    b = await create("second"),
    missing = await create();
  const memory = await r.send({
    type: "memory.propose",
    sessionId: a.sessionId,
    scope: "execution",
    days: 1,
    key: "tone",
    value: "brief-sample",
  });
  const id = memory.memories?.[0]?.id;
  assert(id);
  for (const sessionId of [b.sessionId, missing.sessionId, undefined])
    assert(!(await r.send({ type: "memory.confirm", id, sessionId })).ok);
  assert(
    (await r.send({ type: "memory.confirm", id, sessionId: a.sessionId })).ok,
  );
  for (const { sessionId, threadId, model } of [a, b, a, missing]) {
    const { turnId } = await r.send({
      type: "turn.send",
      text: "hello",
      sessionId,
    });
    assert(turnId);
    assert.equal(
      f.agent.prompts.at(-1)?.includes("brief-sample"),
      model === "first",
    );
    const inputTokens = model === "first" ? 50 : 70;
    r.notify("thread/tokenUsage/updated", {
      threadId,
      turnId,
      tokenUsage: {
        last: { inputTokens },
        total: { totalTokens: inputTokens + 10 },
        modelContextWindow: 1000,
      },
    });
    r.finish(threadId, turnId);
    const samples = r.store
      .listEvents(sessionId, 0)
      .events.filter((e) => e.turnId === turnId && e.type === "agent.observed");
    assert.deepEqual(
      samples.map((e) => [e.payload.nativeThread, e.payload.usage]),
      [
        [
          threadId,
          { input: inputTokens, total: inputTokens + 10, window: 1000 },
        ],
      ],
    );
    const events = r.store
      .listEvents(sessionId, 0)
      .events.filter(
        (e) =>
          e.turnId === turnId &&
          ["turn.started", "turn.completed"].includes(e.type),
      );
    assert.deepEqual(
      events.map((e) => e.payload.model),
      [model, model],
    );
  }
  for (const { sessionId, threadId, model } of [a, b, a]) {
    const { turnId, error } = await r.send({
      type: "turn.send",
      text: "/corax orchestrate inspect",
      sessionId,
    });
    assert(turnId, error?.code);
    r.notify("item/agentMessage/delta", {
      threadId,
      turnId,
      itemId: "i",
      delta: JSON.stringify({
        summary: "check",
        risks: [],
        steps: [read, { ...read, stepId: "other", executorProfileId: "main" }],
      }),
    });
    r.finish(threadId, turnId);
    const rev = r.store.latestPlan(sessionId)?.revision;
    assert(rev);
    assert.equal(rev.author, model);
    assert.deepEqual(
      rev.executors?.map((p) => [p.id, p.model]),
      [
        ["codex", model],
        ["main", model],
      ],
    );
  }
  for (const [sessionId, executor] of [
    [a.sessionId, "second"],
    [missing.sessionId, undefined],
  ] as const) {
    const result = await r.send({
      type: "turn.send",
      sessionId,
      text: "/corax orchestrate inspect",
      executor,
    });
    assert.equal(result.error?.code, "model_not_available");
  }
  const rev = r.store.latestPlan(a.sessionId)!.revision;
  const scope = {
    sessionId: a.sessionId,
    revisionId: rev.revisionId,
    hash: rev.hash,
  };
  assert(
    (await r.send({ ...scope, type: "plan.review", decision: "approved" })).ok,
  );
  models.set(a.threadId, "changed");
  assert.equal(
    (await r.send({ ...scope, type: "run.start" })).error?.code,
    "run_refused",
  );
  assert.equal(r.store.hasRun(a.sessionId, rev.revisionId), false);
});

test("an imported conversation uses its resumed native ID, then the selected model for planning", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const port: CodexAppServerPort = f.agent;
  let native = "original";
  port.threadModel = (id) => (id === "external" ? native : "wrong-local-id");
  port.generateInThread = async () => {
    throw new Error("unexpected_dispatch");
  };
  f.agent.models = [
    { id: "chosen", name: "Chosen", isDefault: true, efforts: [] },
  ];
  const r = f.launch();
  t.after(() => r.close());
  const { sessionId } = await r.send({
    type: "history.import",
    nativeId: "external",
  });
  assert(sessionId);
  assert.notEqual(r.store.listSessions(f.workspace)[0].threadId, "external");
  const send = { type: "turn.send", sessionId } as const;
  const first = await r.send({ ...send, text: "follow" });
  assert(first.turnId);
  r.finish("external", first.turnId);
  const event = r.store
    .listEvents(sessionId, 0)
    .events.find((e) => e.type === "turn.started");
  assert.equal(event?.payload.model, "original");
  const { turnId, error } = await r.send({
    ...send,
    text: "/corax orchestrate review",
    selection: { id: "chosen" },
  });
  assert(turnId, error?.code);
  native = "chosen";
  r.notify("item/agentMessage/delta", {
    threadId: "external",
    turnId,
    itemId: "i",
    delta: JSON.stringify({
      summary: "check",
      risks: [],
      steps: [read, { ...read, stepId: "other", executorProfileId: "main" }],
    }),
  });
  r.finish("external", turnId);
  const rev = r.store.latestPlan(sessionId)?.revision;
  assert(rev);
  assert.equal(rev.author, "chosen");
  assert.deepEqual(
    rev.executors?.map((p) => [p.id, p.model]),
    [
      ["codex", "chosen"],
      ["main", "chosen"],
    ],
  );
  assert(
    (
      await r.send({
        type: "plan.review",
        sessionId,
        revisionId: rev.revisionId,
        hash: rev.hash,
        decision: "approved",
      })
    ).ok,
  );
});
