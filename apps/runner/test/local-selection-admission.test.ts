import assert from "node:assert/strict";
import test from "node:test";
import { defaultPolicy, type ModelOption } from "@corax/protocol";
import { Providers } from "../src/providers/service.js";
import { setup } from "./fixtures/continuity.js";

const models: ModelOption[] = [
  { id: "default", name: "First", isDefault: true, efforts: [] },
  {
    id: "chosen",
    name: "Second",
    isDefault: false,
    efforts: ["medium"],
    defaultEffort: "medium",
  },
];
const turn = (sessionId: string) => ({
  type: "turn.send" as const,
  historySource: "corax" as const,
  sessionId,
  messageId: `local-${sessionId}`,
  selection: { id: "chosen", effort: "medium" as const },
  text: "continue",
});

test("cold orchestration checks the chosen model before an unavailable independent reporter", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const reporter = { instanceId: `codex:${"1".repeat(32)}`, model: "audit" };
  f.agent.providerInstanceId = reporter.instanceId;
  f.agent.models = [
    ...models,
    { id: "audit", name: "Audit", isDefault: false, efforts: [] },
  ];
  const initial = f.launch();
  const { sessionId } = await initial.send({
    type: "session.create",
    historySource: "corax",
  });
  try {
    const set = await initial.send({
      type: "policy.set",
      policy: { ...defaultPolicy, reporter },
    });
    if (process.platform === "darwin") assert(set.ok, set.error?.code);
    else {
      // Reopen a policy saved on a host that supports independent reports.
      assert.equal(set.error?.code, "reporter_unavailable");
      const previous = new Providers(initial.store.path);
      try {
        previous.policy({ ...defaultPolicy, reporter });
      } finally {
        previous.close();
      }
    }
  } finally {
    initial.close();
  }
  assert(sessionId);
  const r = f.launch();
  t.after(r.close);
  const request = { ...turn(sessionId), text: "/corax orchestrate review" };
  const before = r.store.latestSequence();
  f.agent.models = [];
  assert.equal((await r.send(request)).error?.code, "model_not_available");
  f.agent.models = models;
  for (const selection of [
    { id: "removed" },
    { id: "chosen", effort: "high" as const },
  ])
    assert.equal(
      (await r.send({ ...request, selection })).error?.code,
      "model_not_available",
    );
  for (const selection of [request.selection, undefined])
    assert.equal(
      (await r.send({ ...request, selection })).error?.code,
      "reporter_unavailable",
    );
  assert.equal(r.store.latestSequence(), before);
  assert(!r.store.bindings.latest(sessionId));
  assert.equal(f.agent.threadStarts, 0);
  assert.equal(f.agent.turnStarts, 0);
  assert.deepEqual(f.agent.resumes, []);
});

test("concurrent local sends join discovery; a receipt after cache clear needs no catalogue or carrier", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const create = async () => {
    const value = await r.send({
      type: "session.create",
      historySource: "corax",
    });
    assert(value.sessionId);
    return turn(value.sessionId);
  };
  const first = await create();
  const second = await create();
  const catalogue = t.mock.method(f.agent, "listModels", async () => {
    await new Promise<void>((resolve) => setImmediate(resolve));
    return models;
  });
  const results = await Promise.all([r.send(first), r.send(second)]);
  for (const sent of results) {
    assert(sent.sessionId && sent.turnId, sent.error?.code);
    r.finish(r.store.bindings.latest(sent.sessionId)!.nativeId, sent.turnId);
  }
  assert.equal(catalogue.mock.callCount(), 1);
  assert.deepEqual(f.agent.selections, [first.selection, second.selection]);
  assert.notEqual(
    r.store.bindings.latest(first.sessionId)?.nativeId,
    r.store.bindings.latest(second.sessionId)?.nativeId,
  );
  assert.equal(
    (await r.send({ type: "storage.clear", scope: "runtime_cache" })).ok,
    true,
  );
  assert.equal((await r.send(first)).turnId, results[0].turnId);
  assert.equal(catalogue.mock.callCount(), 1);
  assert.equal(f.agent.threadStarts, 2);
  assert.equal(f.agent.turnStarts, 2);
});

test("switching the composer model keeps one Corax session and local context without native resume", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  f.agent.models = models;
  let nativeHistoryCalls = 0;
  for (const name of ["list", "read", "resume"] as const)
    t.mock.method(f.agent.history, name, async () => {
      nativeHistoryCalls++;
      throw new Error("native_history_forbidden");
    });
  t.mock.method(f.agent, "matchesThreadWorkspace", async () => {
    nativeHistoryCalls++;
    throw new Error("native_history_forbidden");
  });

  const r = f.launch();
  t.after(r.close);
  const created = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(created.sessionId && created.threadId);
  const first = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId: created.sessionId,
    messageId: "model-switch-first",
    selection: { id: "default" },
    text: "remember the Corax context ALBATROSS",
  });
  assert(first.turnId, first.error?.code);
  const firstCarrier = r.store.bindings.latest(created.sessionId);
  assert(firstCarrier);
  r.notify("item/agentMessage/delta", {
    threadId: firstCarrier.nativeId,
    turnId: first.turnId,
    itemId: "model-switch-answer",
    delta: "first answer",
  });
  r.finish(firstCarrier.nativeId, first.turnId);

  const second = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId: created.sessionId,
    messageId: "model-switch-second",
    selection: { id: "chosen", effort: "medium" },
    text: "continue after switching the model",
  });
  assert(second.turnId, second.error?.code);
  assert.equal(second.sessionId, created.sessionId);
  assert.equal(second.threadId, created.threadId);
  assert.deepEqual(f.agent.selections, [
    { id: "default" },
    { id: "chosen", effort: "medium" },
  ]);
  assert.match(f.agent.prompts[0], /ALBATROSS/);
  assert.match(f.agent.prompts[1], /switching the model/);
  assert.equal(
    r.store.bindings.latest(created.sessionId)?.nativeId,
    firstCarrier.nativeId,
  );
  assert.equal(nativeHistoryCalls, 0);
});

test("rejected cold model choices do not activate 32 old groups or consume a send receipt", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  const saved = {
    workspace: f.workspace,
    status: "idle",
    createdAt: "2026-12-25T00:00:00Z",
    updatedAt: "2026-12-25T00:00:00Z",
    contextSnapshot: {},
  } as const;
  for (let i = 0; i < 33; i++)
    r.store.saveSession({
      ...saved,
      id: `group-${i}`,
      threadId: `thread-local-${i}`,
    });
  const catalog = t.mock.method(f.agent, "listModels");
  const first = turn("group-0");
  assert.equal((await r.send(first)).error?.code, "model_not_available");
  f.agent.models = models;
  for (let i = 0; i < 32; i++) {
    const invalid = {
      ...turn(`group-${i}`),
      selection: { id: "chosen", effort: "high" as const },
    };
    assert.equal((await r.send(invalid)).error?.code, "model_not_available");
  }
  assert.equal(r.store.latestSequence(), 0);
  assert.equal(f.agent.threadStarts, 0);
  const next = await r.send(turn("group-32"));
  assert(next.turnId, next.error?.code);
  const fixed = await r.send(first);
  assert(fixed.turnId, fixed.error?.code);
  assert.equal(catalog.mock.callCount(), 2);
  assert.equal(f.agent.threadStarts, 2);
  assert.equal(f.agent.turnStarts, 2);
});
