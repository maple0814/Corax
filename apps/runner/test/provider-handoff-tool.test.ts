import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { handoffTool, isCoraxEvent, isHandoff } from "@corax/protocol";
import { sendCommand } from "./fixtures/runner-server.js";
import { fixture } from "./fixtures/handoff-tool.js";

const call = {
  type: "function",
  id: "call_private_123",
  function: { name: "corax_read_handoff", arguments: "{}" },
};
const read = { role: "assistant", tool_calls: [call], reasoning: "UNTRUSTED" };
const firstResponse = {
  model: "helper",
  usage: { input: 11, output: 3, total: 14 },
};
const answer = { role: "assistant", content: "public answer B" };
function reply(
  message: object,
  finish_reason = "tool_calls",
  model = "helper",
) {
  return Response.json({
    model,
    usage:
      finish_reason === "stop"
        ? { prompt_tokens: 2, completion_tokens: 1, total_tokens: 3 }
        : { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 },
    choices: [{ index: 0, finish_reason, message }],
  });
}
test("Codex → one confirmed tool → Codex: isolated packets, one durable receipt and only B's delta", async (t) => {
  const {
    f,
    store,
    threadId,
    sessionId,
    transfer,
    command,
    requests,
    terminal,
  } = await fixture(t, (i) => (i === 1 ? reply(read) : reply(answer, "stop")));
  for (const cross of [
    { ...command, handoff: transfer.digest },
    { ...command, handoffTool: undefined },
  ]) {
    assert.equal(
      (await sendCommand(f, randomUUID(), cross)).error?.code,
      "binding_changed",
    );
  }
  assert.equal(requests.length, 0);
  const done = terminal();
  const started = await sendCommand(f, "send", command);
  assert(started.ok && started.turnId);
  await done;
  assert.equal(
    (await sendCommand(f, "duplicate", command)).turnId,
    started.turnId,
  );
  assert.equal(requests.length, 2);
  assert.doesNotMatch(
    requests[0]!,
    /question B|public constraint A|PROJECT_PRIVATE|EXCLUDED/,
  );
  const first = JSON.parse(requests[0]!);
  assert.equal(first.parallel_tool_calls, false);
  assert.equal(first.tools.length, 1);
  assert.equal(first.tool_choice.function.name, call.function.name);
  assert.doesNotMatch(requests[1]!, /PROJECT_PRIVATE|EXCLUDED|UNTRUSTED/);
  const last = JSON.parse(requests[1]!);
  assert.equal(last.tool_choice, "none");
  assert.deepEqual(last.messages, [
    first.messages[0],
    { role: "assistant", content: null, tool_calls: [call] },
    { role: "tool", tool_call_id: call.id, content: transfer.summary },
    { role: "user", content: "question B token=[REDACTED]" },
  ]);
  const events = store
    .listEvents(sessionId, 0)
    .events.filter((e) => e.turnId === started.turnId);
  assert(events.every(isCoraxEvent));
  assert.deepEqual(
    events.map((e) => e.type),
    [
      "turn.started",
      "item.completed",
      "agent.observed",
      "message.delta",
      "turn.completed",
    ],
  );
  assert.equal(events[0]?.payload.handoffTool, handoffTool);
  assert.deepEqual(events[1]?.payload, {
    method: "corax.read_handoff.v1",
    handoff: command.handoff,
    firstResponse,
  });
  assert.deepEqual(events[2]?.payload, {
    version: 1,
    kind: "api",
    responses: [
      { model: "helper", usage: { input: 11, output: 3, total: 14 } },
      { model: "helper", usage: { input: 2, output: 1, total: 3 } },
    ],
  });
  assert.doesNotMatch(
    JSON.stringify(events),
    /call_private|EXCLUDED|UNTRUSTED/,
  );
  assert.equal(store.bindings.lastMain(sessionId), command.main);
  const back = await sendCommand(f, "back", {
    type: "agent.handoff",
    sessionId,
    target: "codex",
  });
  assert("handoff" in back && isHandoff(back.handoff));
  assert.match(back.handoff.summary, /public answer B/);
  assert.doesNotMatch(
    back.handoff.summary,
    /public constraint A|PROJECT_PRIVATE|EXCLUDED/,
  );
  assert(!("handoffToolDigest" in back));
  const next = await sendCommand(f, "return", {
    type: "turn.send",
    sessionId,
    text: "continue",
    main: "codex",
    handoff: back.handoff.digest,
  });
  assert.equal(next.threadId, threadId);
  assert.equal(f.codex.threadStarts, 1);
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: next.turnId, status: "completed" },
  });
  assert.equal(store.bindings.lastMain(sessionId), "codex");
});

for (const scenario of [
  "wrong model",
  "multiple",
  "arguments",
  "unknown tool",
  "unsolicited text",
  "refusal",
  "second call",
  "final model",
  "first usage",
  "last usage",
  "rotate",
  "binding",
  "cancel first",
  "cancel last",
]) {
  test(`read-only handoff: ${scenario} does not commit or retry`, async (t) => {
    const late = [
      "second call",
      "cancel last",
      "final model",
      "last usage",
    ].includes(scenario);
    const limit = late ? 2 : 1;
    const {
      f,
      store,
      sessionId,
      requests,
      command,
      transfer,
      preview,
      terminal,
      rotate,
    } = await fixture(t, (i, signal): Response | Promise<Response> => {
      if (i < limit) return reply(read);
      switch (scenario) {
        case "wrong model":
          return reply(read, "tool_calls", "another");
        case "multiple":
          return reply({ ...read, tool_calls: [call, call] });
        case "arguments":
          return reply({
            ...read,
            tool_calls: [
              {
                ...call,
                function: { ...call.function, arguments: '{"file":"private"}' },
              },
            ],
          });
        case "unknown tool":
          return reply({
            ...read,
            tool_calls: [
              { ...call, function: { ...call.function, name: "run" } },
            ],
          });
        case "unsolicited text":
          return reply({ ...read, content: "try again" });
        case "refusal":
          return reply(answer, "stop");
        case "second call":
          return reply(read);
        case "final model":
          return reply(answer, "stop", "another");
        case "first usage":
        case "last usage":
          return Response.json({
            model: "helper",
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 99 },
            choices: [
              {
                index: 0,
                finish_reason: i === 1 ? "tool_calls" : "stop",
                message: i === 1 ? read : answer,
              },
            ],
          });
        case "rotate":
          rotate();
          return reply(read);
        case "binding": {
          const binding = store.bindings.latest(sessionId);
          assert(binding);
          store.bindings.add({
            ...binding,
            generation: binding.generation + 1,
            nativeId: randomUUID(),
          });
          return reply(read);
        }
        default:
          return new Promise((_, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason), {
              once: true,
            }),
          );
      }
    });
    const done = terminal();
    const sent = await sendCommand(f, "send", command);
    assert(sent.ok && sent.turnId);
    const cancelled = scenario.startsWith("cancel");
    if (cancelled)
      assert(
        (await sendCommand(f, "stop", { type: "turn.interrupt", sessionId }))
          .ok,
      );
    await done;
    assert.equal(requests.length, limit);
    assert.doesNotMatch(requests[0]!, /question B|public constraint A/);
    const events = store
      .listEvents(sessionId, 0)
      .events.filter((e) => e.turnId === sent.turnId);
    assert.equal(
      events.at(-1)?.type,
      cancelled ? "turn.interrupted" : "turn.failed",
    );
    assert.equal(
      events.filter((e) => e.type === "item.completed").length,
      late ? 1 : 0,
    );
    assert.deepEqual(
      events.find((e) => e.type === "item.completed")?.payload.firstResponse,
      late ? firstResponse : undefined,
    );
    assert(!events.some((e) => e.type === "message.delta"));
    assert(!events.some((e) => e.type === "agent.observed"));
    assert.equal(store.bindings.lastMain(sessionId), "codex");
    const next = await preview();
    assert.equal(next.transfer.summary, transfer.summary);
    assert.equal(next.transfer.throughSeq, transfer.throughSeq);
    assert.notEqual(next.digest, command.handoff);
    assert.equal(
      (await sendCommand(f, "stale", { ...command, messageId: randomUUID() }))
        .error?.code,
      "binding_changed",
    );
    assert.equal(requests.length, limit);
    const beforeResend = store.listEvents(sessionId, 0).events;
    const resent = await sendCommand(f, "resend", command);
    assert.equal(resent.turnId, sent.turnId);
    assert.equal(resent.threadId, sent.threadId);
    assert.equal(requests.length, limit);
    assert.deepEqual(store.listEvents(sessionId, 0).events, beforeResend);
    if (scenario === "binding")
      assert.equal(store.bindings.latest(sessionId)?.generation, 2);
  });
}
