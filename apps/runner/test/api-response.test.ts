import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { isCoraxEvent } from "@corax/protocol";
import { completion, completionResult } from "../src/providers/compatible.js";
import { apiFixture, body, settled, usage } from "./fixtures/api-response.js";
const signal = new AbortController().signal;
const request = (value: unknown) => async () => Response.json(value);

test("ordinary response metadata is bounded, optional and separate from the text generation contract", async () => {
  const args = [
    "https://fixture.invalid/v1",
    "private-fixture-key",
    "requested-alias",
    "question",
    signal,
  ] as const;
  assert.deepEqual(await completionResult(...args, request(body)), {
    text: "public answer",
    responses: [
      { model: "service-snapshot", usage: { input: 19, output: 7, total: 26 } },
    ],
  });
  for (const metadata of [{}, { model: null, usage: null }]) {
    const result = await completionResult(
      ...args,
      request({ choices: body.choices, ...metadata }),
    );
    assert.deepEqual(result.responses, [{ model: null, usage: null }]);
  }
  for (const metadata of [
    { model: "" },
    { model: 12 },
    { model: "x".repeat(129) },
    { usage: [] },
    { usage: { ...usage, prompt_tokens: -1 } },
    { usage: { ...usage, prompt_tokens: 1.5 } },
    { usage: { ...usage, completion_tokens: Number.MAX_SAFE_INTEGER + 1 } },
    { usage: { ...usage, total_tokens: "26" } },
    { usage: { ...usage, total_tokens: 27 } },
    { extra: "private-fixture-key" },
  ])
    await assert.rejects(
      completionResult(...args, request({ ...body, ...metadata })),
      /provider_response/,
    );
  assert.equal(
    await completion(...args, request({ ...body, usage: "unconsumed" })),
    "public answer",
  );
  assert.equal(
    (
      await completionResult(
        ...args,
        request({
          ...body,
          usage: { ...usage, extra: "ignored" },
          ignored: "not forwarded",
        }),
      )
    ).responses.length,
    1,
  );
});

test("API response identity and usage persist once before the terminal event without changing the chosen model", async (t) => {
  const f = await apiFixture(t);
  const command = {
    type: "turn.send",
    historySource: "corax",
    sessionId: f.sessionId,
    main: f.main,
    messageId: "api-response",
    text: "answer this",
  } as const;
  const sent = await f.r.send(command);
  assert(sent.turnId);
  await settled(f);
  const events = f.r.store.listEvents(f.sessionId, 0).events;
  assert(events.every(isCoraxEvent));
  const receipt = events.find((e) => e.type === "agent.observed");
  assert(receipt);
  assert.equal(receipt.turnId, sent.turnId);
  assert.deepEqual(receipt.payload, {
    version: 1,
    kind: "api",
    responses: [
      { model: "service-snapshot", usage: { input: 19, output: 7, total: 26 } },
    ],
  });
  assert(!("nativeThread" in receipt.payload));
  assert(receipt.seq < events.find((e) => e.type === "turn.completed")!.seq);
  assert.equal(
    events.find((e) => e.type === "turn.started")?.payload.model,
    "requested-alias",
  );
  assert.equal(f.r.store.bindings.lastMain(f.sessionId), f.main);
  f.restart();
  assert(
    (
      await f.r.send({
        type: "session.open",
        historySource: "corax",
        sessionId: f.sessionId,
      })
    ).ok,
  );
  assert.equal((await f.r.send(command)).turnId, sent.turnId);
  assert.equal(f.calls(), 1);
  assert.deepEqual(f.r.store.listEvents(f.sessionId, 0).events, events);
});

test("a cancelled API request that returns late cannot publish usage or an answer", async (t) => {
  const f = await apiFixture(t, { deferred: true });
  const sent = await f.r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId: f.sessionId,
    main: f.main,
    messageId: "api-stop",
    text: "wait then stop",
  });
  assert(sent.turnId);
  assert(
    (await f.r.send({ type: "turn.interrupt", sessionId: f.sessionId })).ok,
  );
  f.release();
  await settled(f, "interrupted");
  const events = f.r.store.listEvents(f.sessionId, 0).events;
  assert.equal(events.at(-1)?.type, "turn.interrupted");
  assert(
    !events.some(
      (e) => e.type === "agent.observed" || e.type === "message.delta",
    ),
  );
  assert.equal(f.calls(), 1);
});

for (const metadata of [{}, { model: null, usage: null }])
  test("a legacy API response with no metadata still answers without an observation", async (t) => {
    const f = await apiFixture(t, {
      response: { choices: body.choices, ...metadata },
    });
    const sent = await f.r.send({
      type: "turn.send",
      historySource: "corax",
      sessionId: f.sessionId,
      main: f.main,
      messageId: "no-metadata",
      text: "answer this",
    });
    assert(sent.turnId);
    await settled(f);
    const events = f.r.store.listEvents(f.sessionId, 0).events;
    assert(!events.some((e) => e.type === "agent.observed"));
    assert.equal(
      events.find((e) => e.type === "message.delta")?.payload.delta,
      "public answer",
    );
    assert.equal(events.at(-1)?.type, "turn.completed");
    assert.equal(f.calls(), 1);
  });

test("illegal API usage fails the turn without publishing receipts or an answer", async (t) => {
  const f = await apiFixture(t, {
    response: { ...body, usage: { ...usage, total_tokens: 99 } },
  });
  assert(
    (
      await f.r.send({
        type: "turn.send",
        historySource: "corax",
        sessionId: f.sessionId,
        main: f.main,
        messageId: "bad-metadata",
        text: "answer this",
      })
    ).turnId,
  );
  await settled(f, "failed");
  const events = f.r.store.listEvents(f.sessionId, 0).events;
  assert.equal(events.at(-1)?.payload.code, "provider_response");
  assert(
    !events.some(
      (e) => e.type === "agent.observed" || e.type === "message.delta",
    ),
  );
  assert.equal(f.calls(), 1);
});

for (const scenario of ["new binding", "generation", "credential"] as const)
  test(`ordinary API completion rejects a changed ${scenario}`, async (t) => {
    const f = await apiFixture(t, { deferred: true });
    let handoff: string | undefined;
    if (scenario === "generation") {
      const first = await f.r.send({
        type: "turn.send",
        historySource: "corax",
        sessionId: f.sessionId,
        messageId: "native-first",
        text: "native context",
      });
      assert(first.turnId);
      f.r.finish(
        f.r.store.bindings.latest(f.sessionId)!.nativeId,
        first.turnId,
      );
      handoff = (
        await f.r.send({
          type: "agent.handoff",
          historySource: "corax",
          sessionId: f.sessionId,
          target: f.main,
        })
      ).handoff?.digest;
      assert(handoff);
    }
    const sent = await f.r.send({
      type: "turn.send",
      historySource: "corax",
      sessionId: f.sessionId,
      main: f.main,
      handoff,
      messageId: "changed-owner",
      text: "answer this",
    });
    assert(sent.turnId);
    if (scenario === "credential") f.rotate();
    else {
      const binding = f.r.store.bindings.latest(f.sessionId);
      f.r.store.bindings.add({
        version: 1,
        conversationId: f.sessionId,
        instanceId: "codex:test",
        persistence: "temporary",
        state: "active",
        ...binding,
        generation: (binding?.generation ?? 0) + 1,
        nativeId: randomUUID(),
      });
    }
    f.release();
    await settled(f, "failed");
    const events = f.r.store
      .listEvents(f.sessionId, 0)
      .events.filter((e) => e.turnId === sent.turnId);
    assert.equal(events.at(-1)?.type, "turn.failed");
    assert.equal(events.at(-1)?.payload.code, "binding_changed");
    assert(
      !events.some(
        (e) =>
          e.type === "agent.observed" ||
          e.type === "message.delta" ||
          e.type === "item.completed",
      ),
    );
    assert.equal(f.calls(), 1);
  });
