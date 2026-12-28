import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { handoffTool, isCoraxEvent, record } from "@corax/protocol";
import { answer, requestSummary, restarted } from "./fixtures/cold-handoff.js";

test("a text-only group survives an unavailable empty native thread, with no implicit resume on either side", async (t) => {
  const { a, r, open, requests, binding, sessionId, command } = await restarted(
    t,
    "api",
  );
  a.status = { type: "active" };
  const done = r.terminal();
  const result = await r.send(command);
  assert.equal(result.error, undefined);
  await done;
  assert(result.turnId);
  const reopened = await open();
  assert.deepEqual(r.agent.calls, []);
  assert.equal(requests.length, 2);
  assert.match(requests[1]!, /answer B/);
  assert.equal((await reopened.send(command)).turnId, result.turnId);
  assert.equal(
    (await reopened.send({ type: "turn.send", sessionId, text: "back" })).error
      ?.code,
    "handoff_required",
  );
  assert.deepEqual(reopened.agent.calls, []);
  assert.deepEqual(reopened.store.bindings.latest(sessionId), binding);
  assert.equal(
    reopened.store
      .listEvents(sessionId, 0)
      .events.some((e) => e.payload.reason === "native_resumed"),
    false,
  );
});

test("cold A → B → A checks consent before any RPC and resumes only for the confirmed return", async (t) => {
  const { r, requests, binding, sessionId, threadId, command } =
    await restarted(t);
  const without = { ...command, handoff: undefined };
  assert.equal((await r.send(without)).error?.code, "handoff_required");
  assert.equal(
    (await r.send({ ...command, handoff: "0".repeat(64) })).error?.code,
    "binding_changed",
  );
  assert.deepEqual(r.agent.calls, []);
  assert.equal(requests.length, 0);
  const done = r.terminal();
  const accepted = await r.send(command);
  assert(accepted.turnId);
  await done;
  assert.deepEqual(r.store.bindings.latest(sessionId), binding);
  assert.equal(
    (await r.send({ type: "session.open", sessionId })).continuation,
    "resume",
  );
  assert.equal((await r.send(command)).turnId, accepted.turnId);
  assert.equal(requests.length, 1);
  const back = {
    type: "turn.send",
    sessionId,
    text: "continue",
    main: "codex",
    messageId: randomUUID(),
  } as const;
  assert.equal((await r.send(back)).error?.code, "handoff_required");
  const preview = await r.send({
    type: "agent.handoff",
    sessionId,
    target: "codex",
  });
  assert(preview.handoff);
  assert.match(preview.handoff.summary, /answer B/);
  assert.doesNotMatch(preview.handoff.summary, /opening question/);
  assert.deepEqual(r.agent.calls, []);
  const result = await r.send({ ...back, handoff: preview.handoff.digest });
  assert(result.turnId);
  assert.equal(result.threadId, threadId);
  r.agent.finish(result.turnId);
  assert.deepEqual(r.agent.calls, [
    "thread/list",
    "thread/read",
    "thread/resume",
    "turn/start",
  ]);
  assert.match(r.agent.prompts[0]!, /answer B/);
  assert.doesNotMatch(r.agent.prompts[0]!, /opening question/);
  assert.equal(r.agent.threadStarts, 0);
});

test("a detached text turn is exclusive, interruptible and never owns native notifications", async (t) => {
  const { r, command, sessionId, binding, requests } = await restarted(
    t,
    "native",
    (signal) =>
      new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        }),
      ),
  );
  const stopped = r.terminal("turn.interrupted");
  const result = await r.send(command);
  assert(result.turnId);
  const opened = await r.send({ type: "session.open", sessionId });
  assert.equal(opened.continuation, "resume");
  assert.equal(opened.status, "running");
  const status = await r.send({ type: "session.status", sessionId });
  assert.equal(status.nativeSelection, undefined);
  assert.equal((await r.send(command)).turnId, result.turnId);
  assert.equal(
    (await r.send({ ...command, messageId: randomUUID() })).error?.code,
    "turn_active",
  );
  const sync = {
    type: "history.native",
    sessionId,
    instanceId: binding.instanceId,
  } as const;
  assert.equal((await r.send(sync)).error?.code, "native_busy");
  r.agent.emitNotification("turn/completed", {
    threadId: binding.nativeId,
    turn: { id: result.turnId, status: "completed" },
  });
  r.agent.emitServerRequest({
    id: 91,
    method: "item/commandExecution/requestApproval",
    params: {
      threadId: binding.nativeId,
      turnId: result.turnId,
      itemId: "unrelated",
    },
  });
  assert((await r.send({ type: "turn.interrupt", sessionId })).ok);
  await stopped;
  assert.equal(r.agent.serverRejections.length, 1);
  assert.equal(r.agent.interruptCalls, 0);
  assert.equal(requests.length, 1);
  assert.deepEqual(r.agent.calls, []);
  assert.deepEqual(r.store.bindings.latest(sessionId), binding);
  assert.equal(r.store.bindings.lastMain(sessionId), "codex");
  assert((await r.send(sync)).ok);
  assert.deepEqual(r.agent.calls, ["thread/list"]);
});

test("rejected admission and provider failure both release the slot; a retry must renew consent", async (t) => {
  const { r, command, sessionId, binding, requests } = await restarted(
    t,
    "native",
    () => Response.json({}, { status: 400 }),
  );
  assert.equal(
    (await r.send({ ...command, selection: { id: "native-only" } })).error
      ?.code,
    "model_not_available",
  );
  const failed = r.terminal("turn.failed");
  const result = await r.send(command);
  assert(result.turnId);
  await failed;
  assert.equal(
    (await r.send({ ...command, messageId: randomUUID() })).error?.code,
    "binding_changed",
  );
  assert.equal(
    (await r.send({ type: "session.open", sessionId })).continuation,
    "resume",
  );
  assert.deepEqual(r.store.bindings.latest(sessionId), binding);
  assert.equal(requests.length, 1);
  assert.deepEqual(r.agent.calls, []);
  const back = await r.send({ type: "turn.send", sessionId, text: "continue" });
  assert(back.turnId);
  r.agent.finish(back.turnId);
  assert.deepEqual(r.agent.calls, [
    "thread/list",
    "thread/read",
    "thread/resume",
    "turn/start",
  ]);
});

test("cold read_summary_v1 checks the same detached generation through the second packet", async (t) => {
  let count = 0;
  const { r, command, offer, sessionId, requests, binding } = await restarted(
    t,
    "native",
    () => (++count === 1 ? requestSummary() : answer()),
  );
  assert(offer.handoffToolDigest);
  const done = r.terminal();
  assert(
    (
      await r.send({
        ...command,
        handoff: offer.handoffToolDigest,
        handoffTool,
      })
    ).turnId,
  );
  await done;
  assert.equal(requests.length, 2);
  assert.doesNotMatch(requests[0]!, /opening question|another question/);
  assert.match(requests[1]!, /opening question/);
  assert.equal(r.store.bindings.lastMain(sessionId), command.main);
  assert.deepEqual(r.store.bindings.latest(sessionId), binding);
  assert.deepEqual(r.agent.calls, []);
});

for (const outcome of ["failure", "interruption", "success"] as const)
  test(`read_summary_v1 publishes the first receipt before the second response and retains it after ${outcome} and restart`, async (t) => {
    let count = 0;
    let respond!: (value: Response) => void;
    let cancel!: (reason: unknown) => void;
    const pending = new Promise<Response>((resolve, reject) => {
      respond = resolve;
      cancel = reject;
    });
    const { r, command, offer, sessionId, requests, open } = await restarted(
      t,
      "native",
      async (signal) => {
        if (++count === 1) {
          const body = await requestSummary().json();
          assert(record(body));
          return Response.json({
            ...body,
            usage: { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 },
          });
        }
        signal.addEventListener("abort", () => cancel(signal.reason), {
          once: true,
        });
        return pending;
      },
    );
    assert(offer.handoffToolDigest);
    const cmd = { ...command, handoff: offer.handoffToolDigest, handoffTool };
    const seen = r.terminal("item.completed");
    const { turnId } = await r.send(cmd);
    assert(turnId);
    const { event } = await seen;
    assert(isCoraxEvent(event));
    assert.equal(event.turnId, turnId);
    const first = { model: "reader", usage: { input: 4, output: 1, total: 5 } };
    assert.deepEqual(event.payload.firstResponse, first);
    const rows = (runner: typeof r) =>
      runner.store
        .listEvents(sessionId, 0)
        .events.filter((e) => e.turnId === turnId);
    assert.deepEqual(
      rows(r).map((e) => e.type),
      ["turn.started", "item.completed"],
    );
    assert.deepEqual(rows(r).at(-1), event);
    assert.equal(requests.length, 2);
    const done = r.terminal(
      outcome === "success"
        ? "turn.completed"
        : outcome === "failure"
          ? "turn.failed"
          : "turn.interrupted",
    );
    if (outcome === "interruption")
      assert((await r.send({ type: "turn.interrupt", sessionId })).ok);
    else
      respond(
        outcome === "success" ? answer() : new Response(null, { status: 503 }),
      );
    await done;
    const recorded = rows(r);
    assert.deepEqual(
      recorded
        .filter((e) => e.type === "agent.observed")
        .map((e) => e.payload.responses),
      outcome === "success" ? [[first, { model: "reader", usage: null }]] : [],
    );
    assert.equal(
      recorded.filter((e) => e.type === "message.delta").length,
      outcome === "success" ? 1 : 0,
    );
    const reopened = await open();
    assert.deepEqual(rows(reopened), recorded);
    assert.equal(
      reopened.store.bindings.lastMain(sessionId),
      outcome === "success" ? command.main : "codex",
    );
    assert.deepEqual(reopened.agent.calls, []);
    assert.equal(requests.length, 2);
  });

test("Runner shutdown aborts a pending second handoff packet and reopens only its first receipt", async (t) => {
  let count = 0;
  let resolveAbort!: () => void;
  let rejectPending!: (reason: unknown) => void;
  const aborted = new Promise<void>((resolve) => {
    resolveAbort = resolve;
  });
  const pending = new Promise<Response>((_, reject) => {
    rejectPending = reject;
  });
  const { a, r, command, offer, sessionId, requests, open, stopRunner } =
    await restarted(t, "native", async (signal) => {
      if (++count === 1) {
        const body = await requestSummary().json();
        assert(record(body));
        return Response.json({
          ...body,
          usage: { prompt_tokens: 4, completion_tokens: 1, total_tokens: 5 },
        });
      }
      signal.addEventListener(
        "abort",
        () => {
          resolveAbort();
          rejectPending(signal.reason);
        },
        { once: true },
      );
      return pending;
    });
  assert(offer.handoffToolDigest);
  const cmd = { ...command, handoff: offer.handoffToolDigest, handoffTool };
  const firstReceipt = r.terminal("item.completed");
  const started = await r.send(cmd);
  assert(started.turnId);
  await firstReceipt;
  assert.equal(requests.length, 2);

  await stopRunner();
  await aborted;
  const reopened = await open();
  const rows = reopened.store
    .listEvents(sessionId, 0)
    .events.filter((event) => event.turnId === started.turnId);
  assert.deepEqual(
    rows.map((event) => event.type),
    ["turn.started", "item.completed", "turn.failed"],
  );
  assert.equal(
    rows.filter((event) => event.type === "item.completed").length,
    1,
  );
  assert.equal(
    rows.some((event) => event.type === "message.delta"),
    false,
  );
  assert.equal(
    rows.some((event) => event.type === "agent.observed"),
    false,
  );
  const summary = reopened.store
    .listSessions(a.cwd)
    .find((session) => session.id === sessionId);
  assert(summary);
  assert.equal(summary.status, "failed");
  assert.equal(reopened.store.bindings.lastMain(sessionId), "codex");
  assert.deepEqual(reopened.agent.calls, []);
  assert.equal(requests.length, 2);

  const retryOffer = await reopened.send({
    type: "agent.handoff",
    sessionId,
    target: command.main,
  });
  assert(retryOffer.handoff);
  const retryDone = reopened.terminal();
  const retry = await reopened.send({
    ...command,
    messageId: randomUUID(),
    handoff: retryOffer.handoff.digest,
  });
  assert(retry.turnId);
  await retryDone;
  assert.equal(requests.length, 3);
});

for (const [state, code] of [
  ["busy", "native_busy"],
  ["unknown", "native_unknown"],
  ["resuming", "native_busy"],
  ["invalid", "rebuild_required"],
] as const)
  test(`binding in state ${state} cannot grant a detached text turn`, async (t) => {
    const { r, command, binding, requests } = await restarted(t);
    r.store.bindings.transition(binding, state);
    assert.equal((await r.send(command)).error?.code, code);
    assert.equal(requests.length, 0);
    assert.deepEqual(r.agent.calls, []);
  });

for (const [scenario, code] of [
  ["domain", "capability_unavailable"],
  ["pending", "native_unknown"],
  ["rebuilt", "rebuild_native_first"],
] as const)
  test(`the text route cannot bypass a ${scenario} boundary`, async (t) => {
    const { r, binding, requests, sessionId, command } = await restarted(t);
    if (scenario === "pending")
      r.store.bindings.reserve(
        sessionId,
        `rebuild:${binding.generation}`,
        "0".repeat(64),
      );
    else if (scenario === "domain")
      Object.defineProperty(r.agent, "providerInstanceId", {
        value: "codex:elsewhere",
      });
    else
      r.store.bindings.add({
        ...binding,
        head: undefined,
        generation: binding.generation + 1,
        nativeId: randomUUID(),
      });
    const { handoff } = await r.send({
      type: "agent.handoff",
      sessionId,
      target: command.main,
    });
    assert(handoff);
    assert.equal(
      (await r.send({ ...command, handoff: handoff.digest })).error?.code,
      code,
    );
    assert.equal(requests.length, 0);
    assert.deepEqual(r.agent.calls, []);
    assert.equal(r.agent.threadStarts, 0);
  });

test("a changed binding after the tool request prevents delivery of the public excerpt", async (t) => {
  const { r, command, offer, sessionId, requests, binding } = await restarted(
    t,
    "native",
    () => {
      r.store.bindings.transition(binding, "unknown");
      return requestSummary();
    },
  );
  assert(offer.handoffToolDigest);
  const failed = r.terminal("turn.failed");
  assert(
    (
      await r.send({
        ...command,
        handoff: offer.handoffToolDigest,
        handoffTool,
      })
    ).turnId,
  );
  await failed;
  assert.equal(requests.length, 1);
  assert.doesNotMatch(requests[0]!, /opening question|another question/);
  assert.equal(r.store.bindings.lastMain(sessionId), "codex");
  assert.equal(r.store.bindings.latest(sessionId)?.state, "unknown");
  assert.deepEqual(r.agent.calls, []);
});
