import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { defaultPolicy, isCoraxEvent } from "@corax/protocol";
import { setup, read } from "./fixtures/executor-choice.js";
import { sendCommand, waitForMessage } from "./fixtures/runner-server.js";

const args = {
  title: "Read only",
  task: "Count the vowels in Corax",
  check: "Two vowels",
};
const policy = {
  ...defaultPolicy,
  mode: "manual",
  participation: "coordinate",
  report: "manual",
} as const;

async function configured(t: TestContext) {
  const ctx = await setup(t, false);
  const { f, port } = ctx;
  Object.assign(port, {
    hasAnalysisTool: () => true,
    threadModel: () => "default",
    providerInstanceId: "codex:" + "a".repeat(32),
  });
  assert((await sendCommand(f, "manual", { type: "policy.set", policy })).ok);
  const { sessionId, threadId } = await sendCommand(f, "isolated", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  let n = 0;
  const begin = async (text = "/corax delegate count") => {
    const { turnId } = await sendCommand(f, "send" + ++n, {
      type: "turn.send",
      sessionId,
      text,
    });
    assert(turnId);
    const scope = { threadId, turnId };
    const fields = {
      namespace: null,
      tool: "corax_propose_analysis",
      arguments: args,
    };
    const item = { ...fields, type: "dynamicToolCall", id: "call-" + n };
    const notify = (method: string, extra: Record<string, unknown>) =>
      f.codex.emitNotification(method, {
        ...scope,
        item: { ...item, ...extra },
      });
    const start = () => notify("item/started", { status: "inProgress" });
    const request = (extra: Record<string, unknown> = {}) =>
      f.codex.emit("request", {
        method: "item/tool/call",
        id: n,
        params: {
          ...scope,
          ...fields,
          callId: item.id,
          supportedResultFormat: "structuredContent",
          ...extra,
        },
      });
    const complete = (extra: Record<string, unknown> = {}) =>
      notify("item/completed", {
        status: "completed",
        ...f.codex.serverResponses.at(-1)?.result,
        ...extra,
      });
    const finish = async (status = "completed", items?: unknown[]) => {
      const done = waitForMessage(
        f.socket,
        (m) =>
          isCoraxEvent(m.event) &&
          m.event.turnId === turnId &&
          m.event.type === `turn.${status}`,
      );
      f.codex.emitNotification("item/agentMessage/delta", {
        ...scope,
        itemId: "fake",
        delta: JSON.stringify({
          summary: "text substitution",
          risks: [],
          steps: [read],
        }),
      });
      f.codex.emitNotification("turn/completed", {
        threadId,
        turn: { id: turnId, status, items },
      });
      await done;
    };
    return { start, request, complete, finish, turnId };
  };
  return { ...ctx, sessionId, threadId, begin };
}

test("one native proposal becomes a manual revision only after the exact tool completion and terminal", async (t) => {
  const { f, store, sessionId, begin, calls } = await configured(t);
  const turn = await begin();
  turn.start();
  turn.request();
  assert.equal(f.codex.serverResponses.length, 1);
  assert.equal(f.codex.serverResponses[0].result.success, true);
  assert(!store.latestPlan(sessionId));
  turn.complete();
  assert(!store.latestPlan(sessionId));
  await turn.finish();
  const plan = store.latestPlan(sessionId);
  assert(plan && !plan.review);
  assert.deepEqual(plan.revision.draft, {
    summary: args.title,
    risks: [],
    steps: [
      {
        ...read,
        stepId: "analysis",
        title: args.title,
        description: args.task,
        acceptanceCriteria: [args.check],
        timeout: 120,
      },
    ],
  });
  const { revisionId, hash } = plan.revision;
  const scope = { sessionId, revisionId, hash };
  assert(!(await sendCommand(f, "early", { type: "run.start", ...scope })).ok);
  assert(
    (
      await sendCommand(f, "reject", {
        type: "plan.review",
        decision: "rejected",
        ...scope,
      })
    ).ok,
  );
  assert(!(await sendCommand(f, "denied", { type: "run.start", ...scope })).ok);
  assert.deepEqual(calls, []);
  turn.request();
  assert.equal(f.codex.serverRejections.length, 1);
});

test("wrong binding, extra scope, conflicting receipts, repeated RPCs or mere JSON never grant a delegation", async (t) => {
  const { f, store, sessionId, begin, calls } = await configured(t);
  for (const invalid of [
    { callId: "other" },
    { turnId: "other" },
    { threadId: "other" },
    { namespace: "other" },
    { tool: "other" },
    { arguments: { ...args, workspaceScope: ["evil.txt"] } },
    { extra: true },
    { arguments: { ...args, task: "b".repeat(1025) } },
    { arguments: { ...args, task: "invalid\ud800" } },
  ]) {
    const turn = await begin();
    turn.start();
    turn.request(invalid);
    turn.complete();
    await turn.finish();
    assert(!store.latestPlan(sessionId));
  }
  assert.equal(f.codex.serverResponses.length, 0);
  for (const mode of [
    "text",
    "lost",
    "missing-start",
    "duplicate",
    "mismatch",
    "bad-content",
    "extra-content",
    "terminal-tool",
    "terminal-conflict",
    "stopped",
    "interrupted",
    "failed",
    "changed",
  ]) {
    const turn = await begin();
    if (mode !== "text") {
      if (mode !== "missing-start") turn.start();
      turn.request();
      if (mode === "duplicate") turn.request();
      if (mode === "extra-content") {
        const output = f.codex.serverResponses.at(-1)?.result.contentItems;
        assert(Array.isArray(output));
        turn.complete({ contentItems: [{ ...output[0], extra: true }] });
      } else if (mode !== "lost")
        turn.complete(
          mode === "mismatch"
            ? { arguments: { ...args, check: "other" } }
            : mode === "bad-content"
              ? { contentItems: [] }
              : {},
        );
      if (mode === "stopped")
        assert(
          (await sendCommand(f, "stop", { type: "turn.interrupt", sessionId }))
            .ok,
        );
      if (mode === "changed")
        Object.assign(f.codex, { providerInstanceId: "codex:other" });
    }
    await turn.finish(
      mode === "interrupted" || mode === "failed" ? mode : "completed",
      mode === "terminal-tool"
        ? [{ type: "commandExecution" }]
        : mode === "terminal-conflict"
          ? [{ type: "dynamicToolCall", id: "other" }]
          : undefined,
    );
    assert(!store.latestPlan(sessionId), mode);
  }
  assert.deepEqual(calls, []);
});

test("a changed model or a lost registration cannot publish an already acknowledged proposal", async (t) => {
  const { port, store, sessionId, begin, calls } = await configured(t);
  for (const change of ["model", "registration"]) {
    port.threadModel = () => "default";
    const turn = await begin();
    turn.start();
    turn.request();
    turn.complete();
    if (change === "model") port.threadModel = () => "chosen";
    else port.hasAnalysisTool = () => false;
    await turn.finish();
    assert(!store.latestPlan(sessionId));
  }
  assert.deepEqual(calls, []);
});

test("ordinary chat cannot use the proposal tool on the opted-in main thread", async (t) => {
  const { f, store, sessionId, begin, calls } = await configured(t);
  const turn = await begin("Count vowels without delegation");
  turn.start();
  turn.request();
  turn.complete();
  await turn.finish();
  assert.equal(f.codex.serverResponses.length, 0);
  assert.equal(f.codex.serverRejections.length, 1);
  assert(!store.latestPlan(sessionId));
  assert.deepEqual(calls, []);
});

test("a post-run question cannot revive a completed proposal or reuse its approval", async (t) => {
  const { f, store, sessionId, threadId, begin, calls } = await configured(t);
  const proposal = await begin();
  proposal.start();
  proposal.request();
  proposal.complete();
  await proposal.finish();
  const { revisionId, hash } = store.latestPlan(sessionId)!.revision;
  const scope = { sessionId, revisionId, hash };
  assert(
    (
      await sendCommand(f, "allow", {
        ...scope,
        type: "plan.review",
        decision: "approved",
      })
    ).ok,
  );
  const complete = waitForMessage(
    f.socket,
    (m) =>
      isCoraxEvent(m.event) &&
      m.event.sessionId === sessionId &&
      m.event.type === "workflow.graph",
  );
  assert((await sendCommand(f, "start", { ...scope, type: "run.start" })).ok);
  const { event } = await complete;
  assert(isCoraxEvent(event) && event.payload.status === "completed");
  const before = store.listEvents(sessionId, 0).events;
  const last = before.filter((e) => e.type === "run.fact").at(-1)!;
  assert.equal(last.payload.runId, event.payload.runId);
  const ask = {
    type: "turn.send",
    main: "codex",
    sessionId,
    messageId: "ask",
    text: `Explain run ${last.payload.runId} #${last.payload.index}. Analyze only.`,
  } as const;
  const sent = await sendCommand(f, "question", ask);
  const { turnId } = sent;
  assert(turnId && turnId !== proposal.turnId && sent.threadId === threadId);
  proposal.request();
  f.codex.emitServerRequest({
    id: 42,
    method: "item/tool/call",
    params: {
      threadId,
      turnId,
      tool: "corax_propose_analysis",
      arguments: args,
      callId: "not-a-planning-turn",
    },
  });
  assert.equal(f.codex.serverRejections.length, 2);
  assert.equal(f.codex.serverResponses.length, 1);
  const done = waitForMessage(
    f.socket,
    (m) =>
      isCoraxEvent(m.event) &&
      m.event.turnId === turnId &&
      m.event.type === "turn.completed",
  );
  f.codex.emitNotification("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "answer",
    delta: "Done",
  });
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  await done;
  assert.equal((await sendCommand(f, "duplicate", ask)).turnId, turnId);
  assert.equal(
    (
      await sendCommand(f, "altered", {
        ...ask,
        text: "/corax delegate do it again",
      })
    ).error?.code,
    "request_id_conflict",
  );
  assert(!(await sendCommand(f, "revive", { ...scope, type: "run.start" })).ok);
  const tail = store.listEvents(sessionId, before.at(-1)!.seq).events;
  assert.deepEqual(
    tail.filter((e) => e.type === "message.delta").map((e) => e.payload.delta),
    ["Done"],
  );
  assert(!tail.some((e) => /^(approval|run|plan|workflow)\./.test(e.type)));
  assert.equal(f.codex.turnStarts, 2);
  assert.equal(calls.length, 1);
});
