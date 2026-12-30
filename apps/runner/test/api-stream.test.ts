import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { isCoraxEvent } from "@corax/protocol";
import { completionResult } from "../src/providers/compatible.js";
import { apiFixture, settled, usage } from "./fixtures/api-response.js";
import { fixture } from "./fixtures/handoff-tool.js";
import { sendCommand, waitForMessage } from "./fixtures/runner-server.js";

const headers = { "Content-Type": "text/event-stream; charset=UTF-8" };
const done = "data: [DONE]\n\n";
const frame = (value: object) => `data: ${JSON.stringify(value)}\r\n\r\n`;
const part = (content: string, finish_reason: string | null = null) =>
  frame({
    model: "helper",
    choices: [{ index: 0, delta: { content }, finish_reason }],
    usage: null,
  });
const tail =
  frame({
    choices: [],
    usage: { ...usage, prompt_tokens_details: { cached_tokens: 10 } },
  }) + done;

function source() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  let cancelled = 0;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel() {
      cancelled++;
    },
  });
  return {
    response: new Response(body, { headers }),
    push: (text: string | Uint8Array) =>
      controller.enqueue(typeof text === "string" ? Buffer.from(text) : text),
    close: () => controller.close(),
    cancelled: () => cancelled,
  };
}

async function open(t: TestContext) {
  const s = source();
  const f = await apiFixture(t, {
    chat(init) {
      const request = JSON.parse(String(init?.body));
      assert.equal(request.stream, true);
      assert.deepEqual(request.stream_options, { include_usage: true });
      return s.response;
    },
  });
  const command = {
    type: "turn.send",
    historySource: "corax",
    sessionId: f.sessionId,
    main: f.main,
    messageId: "stream",
    text: "question",
  } as const;
  const sent = await f.r.send(command);
  assert(sent.turnId);
  const events = () =>
    f.r.store
      .listEvents(f.sessionId, 0)
      .events.filter((e) => e.turnId === sent.turnId);
  const transcript = () =>
    f.r.store.transcriptPage(f.f.workspace, f.sessionId, f.threadId).messages;
  const bytes = Buffer.from(
    ": ping\r\n\r\n" +
      frame({
        choices: [
          { delta: { role: "assistant", reasoning_content: "PRIVATE_TRACE" } },
        ],
      }) +
      part("第一段"),
  );
  const cut = bytes.indexOf("第") + 1;
  s.push(bytes.subarray(0, cut));
  s.push(bytes.subarray(cut, bytes.length - 3));
  s.push(bytes.subarray(bytes.length - 3));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(events().at(-1)?.type, "message.delta");
  assert.equal(transcript().at(-1)?.text, "第一段");
  assert.equal(transcript().at(-1)?.streaming, true);
  return { s, f, events, transcript, command, sent };
}

test("ordinary chat persists a prefix before the upstream continues, one receipt and one complete answer on reopen", async (t) => {
  const { s, f, events, transcript, command, sent } = await open(t);
  s.push(part(" **第二段** 🌌", "stop") + tail);
  await settled(f);
  const all = events();
  const parts = all.filter((e) => e.type === "message.delta");
  assert(
    parts.length >= 2 &&
      parts[0].itemId &&
      parts.every((e) => e.itemId === parts[0].itemId),
  );
  assert.equal(all.at(-1)?.type, "turn.completed");
  assert.deepEqual(
    all
      .filter((e) => e.type === "agent.observed")
      .map((e) => e.payload.responses),
    [
      [
        {
          model: "helper",
          usage: { input: 19, output: 7, total: 26, cachedInput: 10 },
        },
      ],
    ],
  );
  assert.doesNotMatch(JSON.stringify(all), /PRIVATE_TRACE/);
  assert.equal(s.cancelled(), 1);
  f.restart();
  assert.deepEqual(
    transcript().map((m) => m.text),
    ["question", "第一段 **第二段** 🌌"],
  );
  assert.equal(transcript()[1].streaming, undefined);
  assert.equal((await f.r.send(command)).turnId, sent.turnId);
  assert.equal(f.calls(), 1);
});

for (const action of ["stop", "rotate", "eof", "invalid usage"] as const)
  test(`chat stream: ${action} preserves only the confirmed prefix and no receipt`, async (t) => {
    const { s, f, events, transcript } = await open(t);
    if (action === "stop")
      assert(
        (await f.r.send({ type: "turn.interrupt", sessionId: f.sessionId })).ok,
      );
    if (action === "rotate") {
      f.rotate();
      s.push(part("旧答复", "stop") + tail);
    }
    if (action === "eof") s.close();
    if (action === "invalid usage")
      s.push(
        part("", "stop") +
          frame({ choices: [], usage: { ...usage, total_tokens: 2 } }) +
          done,
      );
    await settled(f, action === "stop" ? "interrupted" : "failed");
    const last = events().at(-1);
    assert.equal(
      last?.type,
      action === "stop" ? "turn.interrupted" : "turn.failed",
    );
    if (action !== "stop")
      assert.equal(
        last?.payload.code,
        action === "rotate" ? "binding_changed" : "provider_response",
      );
    if (action !== "eof") assert.equal(s.cancelled(), 1);
    assert(!events().some((e) => e.type === "agent.observed"));
    assert.equal(transcript().at(-1)?.text, "第一段");
    assert.equal(
      transcript().at(-1)?.incomplete,
      action === "stop" ? "stopped" : "failed",
    );
    assert.equal(f.calls(), 1);
  });

test("confirmed handoff streams only the answer over WebSocket while the second request is still open", async (t) => {
  const s = source();
  const first = Response.json({
    model: "helper",
    choices: [
      {
        finish_reason: "tool_calls",
        message: {
          role: "assistant",
          tool_calls: [
            {
              id: "read_once",
              type: "function",
              function: { name: "corax_read_handoff", arguments: "{}" },
            },
          ],
        },
      },
    ],
  });
  const { f, command, requests, terminal, store, sessionId } = await fixture(
    t,
    (i) => (i === 1 ? first : s.response),
  );
  const arrived = waitForMessage(
    f.socket,
    (m) =>
      isCoraxEvent(m.event) &&
      m.event.type === "message.delta" &&
      m.event.payload.delta === "Hello",
  );
  const sent = await sendCommand(f, "handoff-stream", command);
  assert(sent.turnId);
  assert.equal(JSON.parse(requests[0]).stream, false);
  assert.equal(JSON.parse(requests[1]).stream, true);
  s.push(
    frame({
      model: "helper",
      choices: [{ delta: { role: "assistant", content: "Hello" } }],
    }),
  );
  await arrived;
  const end = terminal();
  s.push(part("，世界。", "stop") + tail);
  await end;
  const events = store
    .listEvents(sessionId, 0)
    .events.filter((e) => e.turnId === sent.turnId);
  assert.equal(events.at(-1)?.type, "turn.completed");
  assert.equal(
    events
      .filter((e) => e.type === "message.delta")
      .map((e) => e.payload.delta)
      .join(""),
    "Hello，世界。",
  );
  assert.equal(events.filter((e) => e.type === "item.completed").length, 1);
  assert.deepEqual(
    events
      .filter((e) => e.type === "agent.observed")
      .map((e) => e.payload.responses),
    [
      [
        { model: "helper", usage: null },
        {
          model: "helper",
          usage: { input: 19, output: 7, total: 26, cachedInput: 10 },
        },
      ],
    ],
  );
  assert.equal(requests.length, 2);
});

function readStream(input: string | Uint8Array, published: string[]) {
  return completionResult(
    "https://fixture.invalid/v1",
    "fixture-credential",
    "requested",
    "question",
    new AbortController().signal,
    async () =>
      new Response(typeof input === "string" ? input : Buffer.from(input), {
        headers,
      }),
    (text) => published.push(text),
  );
}

test("API stream accepts multiline data and no usage, filters secrets split across frames", async () => {
  const chunks: string[] = [];
  const result = await readStream(
    'data: {"choices":\ndata: [{"delta":{"content":"answer "}}]}\n\n' +
      part("api_ke") +
      part('y = "not public"', "stop") +
      done,
    chunks,
  );
  assert.equal(chunks.join(""), "answer api_key = [REDACTED]");
  assert.deepEqual(result.responses, [{ model: "helper", usage: null }]);
});

test("bad or incomplete SSE never yields a complete answer", async () => {
  for (const input of [
    part("fixture-") + part("credential", "stop") + done,
    part("no stop") + done,
    part("no end", "stop"),
    part("bad", "length") + done,
    part("a", "stop") + part("after stop") + done,
    frame({ choices: [{ delta: { tool_calls: [{}] } }] }) + done,
    frame({ choices: [{ delta: { content: "more" } }, { delta: {} }] }) + done,
    frame({ choices: [{ index: 1, delta: { content: "other" } }] }) + done,
    frame({ choices: [{ delta: { role: "user" } }] }) + done,
    frame({ error: { message: "upstream error" } }) + done,
    "event: error\ndata: {}\n\n",
    "data: {\n\n",
    Uint8Array.of(0xff),
    part("a".repeat(65537), "stop") + done,
    ":" + " ".repeat(1024 * 1024),
  ]) {
    const chunks: string[] = [];
    await assert.rejects(readStream(input, chunks), /provider_response/);
    assert.doesNotMatch(chunks.join(""), /fixture-|credential|upstream error/);
  }
});

test("stream snapshots round-trip through SQLite before final usage, without another request", async (t) => {
  const { s, f, events } = await open(t);
  for (const n of [3, 5]) {
    s.push(
      frame({
        model: "helper",
        choices: [{ index: 0, delta: { content: "word ".repeat(104) } }],
        usage: {
          prompt_tokens: 19,
          completion_tokens: n,
          total_tokens: 19 + n,
          prompt_cache_hit_tokens: 8,
          completion_tokens_details: { reasoning_tokens: 1 },
        },
        model_context_window: 1024,
      }),
    );
    await new Promise((resolve) => setImmediate(resolve));
  }
  const live = events().filter((e) => e.payload.apiSample);
  assert.equal(live.length, 2);
  assert(live.every(isCoraxEvent));
  assert.deepEqual(live[1].payload.apiSample, {
    model: "helper",
    usage: {
      input: 19,
      output: 5,
      total: 24,
      cachedInput: 8,
      reasoning: 1,
      window: 1024,
    },
  });
  assert(
    !isCoraxEvent({
      ...live[1],
      payload: {
        ...live[1].payload,
        apiSample: {
          model: "helper",
          usage: { input: 19, output: 5, total: 24, reasoning: 6 },
        },
      },
    }),
  );
  s.push(part("", "stop") + tail);
  await settled(f);
  assert.equal(events().filter((e) => e.type === "agent.observed").length, 1);
  f.restart();
  assert.deepEqual(
    events().filter((e) => e.payload.apiSample),
    live,
  );
  assert.equal(f.calls(), 1);
});

test("many small SSE events can cross 1 MiB in a single read; one oversized multiline event cannot", async () => {
  const frames = part("hi ").repeat(11000) + part("end", "stop") + tail;
  assert(Buffer.byteLength(frames) > 1024 * 1024);
  const published: string[] = [];
  const result = await readStream(frames, published);
  assert.equal(result.text, "hi ".repeat(11000) + "end");
  assert.equal(published.join(""), result.text);
  assert.equal(result.responses[0].usage?.total, 26);
  const oversized =
    ": 你好世界\n".repeat(90000) + "\n" + part("answer", "stop") + done;
  await assert.rejects(readStream(oversized, []), /provider_response/);
});

const nextRead = () => new Promise<void>((resolve) => setImmediate(resolve));
function timedStream(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const s = source();
  const result = completionResult(
    "https://fixture.invalid/v1",
    "fixture-credential",
    "requested",
    "question",
    new AbortController().signal,
    async () => s.response,
    () => {},
  );
  return { ...s, result };
}
test("a progressing response survives 90s; only a validated content delta renews the idle timer", async (t) => {
  const s = timedStream(t);
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(50000);
    s.push(part("ok "));
    await nextRead();
  }
  s.push(part("end", "stop") + tail);
  assert.equal((await s.result).text, "ok ok ok ok end");
  assert.equal(s.cancelled(), 1);
});
for (const first of [true, false])
  test(`provider timeout: ${first ? "first content" : "idle"} cancels the stalled stream`, async (t) => {
    const s = timedStream(t);
    if (!first) s.push(part("started "));
    await nextRead();
    const failure = assert.rejects(
      s.result,
      first ? /provider_first_timeout/ : /provider_idle_timeout/,
    );
    t.mock.timers.tick(first ? 119999 : 59999);
    s.push(": keepalive\n\n" + part(""));
    await nextRead();
    assert.equal(s.cancelled(), 0);
    t.mock.timers.tick(1);
    await failure;
    assert.equal(s.cancelled(), 1);
  });

test("explicit API retry binds the failed request and concurrent attempts execute only once", async (t) => {
  const requests: string[] = [];
  const f = await apiFixture(t, {
    chat(init) {
      requests.push(String(init?.body));
      return new Response(
        requests.length === 1 ? part("partial") : part("answer", "stop") + tail,
        { headers },
      );
    },
  });
  const original = {
    type: "turn.send",
    historySource: "corax",
    sessionId: f.sessionId,
    main: f.main,
    messageId: "original",
    text: "question",
  } as const;
  const sent = await f.r.send(original);
  assert(sent.turnId);
  await settled(f, "failed");
  const events = () => f.r.store.listEvents(f.sessionId, 0).events;
  const failed = events().find((e) => e.type === "turn.failed");
  assert.equal(failed?.payload.retryMessageId, "original");
  const retry = { ...original, messageId: "second", retryOf: sent.turnId };
  assert.equal(
    (await f.r.send({ ...retry, messageId: "edited", text: "other" })).ok,
    false,
  );
  const [a, b] = await Promise.all([
    f.r.send(retry),
    f.r.send({ ...retry, messageId: "double" }),
  ]);
  assert(a.ok && a.turnId && a.turnId !== sent.turnId);
  assert(!b.ok);
  await settled(f);
  assert.equal(
    events().filter(
      (e) => e.type === "turn.started" && e.payload.retryOf === sent.turnId,
    ).length,
    1,
  );
  assert.equal(requests.length, 2);
  assert.equal(requests[0], requests[1]);
  f.restart();
  assert.equal((await f.r.send(retry)).turnId, a.turnId);
  assert(!(await f.r.send({ ...retry, messageId: "different" })).ok);
  assert.equal(f.calls(), 2);
});
