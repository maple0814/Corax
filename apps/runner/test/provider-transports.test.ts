import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  configuredGemini,
  localCatalogs,
} from "../src/providers/local-catalogs.js";
import {
  mkdirSync,
  writeFileSync,
  symlinkSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  isHandoff,
  type CoraxCommand,
  isProviderCommand,
  isProviderSettings,
  remoteRef,
  type ProviderCommand,
} from "@corax/protocol";
import { LegacyApiProviders } from "./fixtures/legacy-api.js";
import { messages } from "../src/providers/anthropic.js";
import type { Vault } from "../src/providers/credentials.js";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
function vault() {
  const entries = new Map<string, string>();
  const get: Vault = (id) => ({
    getPassword: () => entries.get(id) ?? null,
    setPassword: (v) => {
      entries.set(id, v);
    },
    deletePassword: () => entries.delete(id),
  });
  return get;
}
const type = "provider.manage" as const;
const model = "shared-chat";
const message = {
  type: "message",
  model,
  role: "assistant",
  content: [],
  usage: {
    input_tokens: 9,
    output_tokens: 1,
    cache_read_input_tokens: 4,
    cache_creation_input_tokens: 2,
  },
};
function frames(text = "来自 Claude", reason = "end_turn") {
  return [
    { type: "message_start", message },
    { type: "ping" },
    {
      type: "content_block_start",
      index: 0,
      content_block: { type: "text", text: "" },
    },
    {
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text },
    },
    { type: "content_block_stop", index: 0 },
    {
      type: "message_delta",
      delta: { stop_reason: reason },
      usage: { output_tokens: 7 },
    },
    { type: "message_stop" },
  ];
}
function sse(events: unknown[], done = false) {
  const bytes = new TextEncoder().encode(
    events.map((v) => "data: " + JSON.stringify(v) + "\r\n\r\n").join("") +
      (done ? "data: [DONE]\n\n" : ""),
  );
  return new Response(
    new ReadableStream({
      start(c) {
        for (let i = 0; i < bytes.length; i += 7)
          c.enqueue(bytes.slice(i, i + 7));
        c.close();
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  );
}
const transports = ["anthropic", "gemini", "xai"] as const;
test("Claude, Gemini and Grok bind endpoint and credential independently of model name across reload", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "corax-transport-"));
  const keys = vault();
  const signal = new AbortController().signal;
  const addresses = [
    "https://a.invalid/v1",
    "https://g.invalid/v1beta/openai",
    "https://x.invalid/v1",
  ];
  const secrets = addresses.map(() => randomUUID());
  const calls: string[] = [];
  const create = () =>
    new LegacyApiProviders(
      join(dir, "history.sqlite"),
      keys,
      async (input, init) => {
        const url = String(input);
        calls.push(url);
        const i = addresses.findIndex((addr) => url.startsWith(addr + "/"));
        assert(i >= 0);
        const headers = new Headers(init?.headers);
        assert.equal(init?.redirect, "error");
        assert.equal(
          headers.get("authorization"),
          i === 0 ? null : `Bearer ${secrets[i]}`,
        );
        assert.equal(headers.get("x-api-key"), i === 0 ? secrets[i] : null);
        assert.equal(headers.has("anthropic-version"), i === 0);
        if (url.endsWith("/models"))
          return Response.json({
            data: [{ id: model, max_input_tokens: 123456 }],
          });
        const payload = JSON.parse(String(init?.body));
        assert.equal(payload.model, model);
        assert.equal(payload.messages[0].content, "question");
        assert(!payload.tools && !payload.stream_options);
        if (!i) {
          assert.equal(url, addresses[i] + "/messages");
          assert(payload.max_tokens > 0);
          return payload.stream
            ? sse(frames())
            : Response.json({
                ...message,
                content: [{ type: "text", text: "Claude" }],
                stop_reason: "end_turn",
              });
        }
        assert.equal(url, addresses[i] + "/chat/completions");
        return sse(
          [
            {
              model,
              choices: [
                {
                  index: 0,
                  delta: { role: "assistant", content: transports[i] },
                  finish_reason: "stop",
                },
              ],
            },
          ],
          true,
        );
      },
    );
  let p = create();
  t.after(() => {
    p.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const run = (cmd: ProviderCommand) => p.command(cmd, () => true);
  const ids: string[] = [];
  for (const [i, transport] of transports.entries()) {
    const data = { type, transport, baseUrl: addresses[i], key: secrets[i] };
    const probe = { ...data, action: "probe", mode: "models" } as const;
    assert(isProviderCommand(probe));
    assert(!isProviderCommand({ ...probe, transport: "unsupported" }));
    assert((await run(probe)).ok);
    assert.equal(p.settings().providers.length, i);
    const save = { ...data, action: "save", name: transport } as const;
    assert(isProviderCommand(save));
    assert((await run(save)).ok);
    const provider = p
      .settings()
      .providers.find((x) => x.transport === transport)!;
    ids.push(provider.id);
    assert((await run({ type, action: "refresh", id: provider.id })).ok);
    assert(
      (
        await run({
          type,
          action: "classify",
          model,
          id: provider.id,
          agentId: "claude-code",
        })
      ).ok,
    );
    const mismatch = await run({
      ...save,
      id: provider.id,
      key: "",
      transport: i === 0 ? "xai" : "anthropic",
    });
    assert(
      "error" in mismatch && mismatch.error.code === "provider_key_required",
    );
  }
  p.close();
  p = create();
  assert(isProviderSettings(p.settings()));
  assert(!secrets.some((k) => JSON.stringify(p.settings()).includes(k)));
  for (const [i, id] of ids.entries()) {
    const ref = remoteRef(id, model);
    let streamed = "";
    const result = await p.respond(ref, "question", signal, (s) => {
      streamed += s;
    });
    assert.equal(result.text, i === 0 ? "来自 Claude" : transports[i]);
    assert.equal(streamed, result.text);
    if (!i) {
      assert.deepEqual(result.responses[0].usage, {
        input: 15,
        output: 7,
        total: 22,
        cachedInput: 4,
      });
      assert.equal(await p.generate(ref, "question", signal), "Claude");
    }
  }
  assert.equal(calls.length, 13);
});
test("Messages rejects tool blocks, truncation, split key echoes and cancellation without a second request", async () => {
  const key = randomUUID();
  const bound = {
    base: "https://a.invalid/v1",
    key,
    model,
    activeSignal: new AbortController().signal,
    onDelta: () => {},
  };
  const leaked = frames(key.slice(0, 12));
  leaked.splice(4, 0, {
    type: "content_block_delta",
    index: 0,
    delta: { type: "text_delta", text: key.slice(12) },
  });
  for (const events of [
    frames().slice(0, -1),
    frames("partial", "max_tokens"),
    leaked,
    frames().map((x) =>
      x.content_block ? { ...x, content_block: { type: "tool_use" } } : x,
    ),
  ]) {
    let calls = 0;
    await assert.rejects(
      messages(bound, "question", async () => {
        calls++;
        return sse(events);
      }),
      /provider_response/,
    );
    assert.equal(calls, 1);
  }
  const controller = new AbortController();
  let cancelled = false;
  const response = messages(
    { ...bound, activeSignal: controller.signal },
    "question",
    async () =>
      new Response(
        new ReadableStream({
          cancel() {
            cancelled = true;
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      ),
  );
  await new Promise<void>((resolve) => setImmediate(resolve));
  controller.abort();
  await assert.rejects(response, { name: "AbortError" });
  assert(cancelled);
});
test("one Corax group hands off Claude → Gemini → Grok through confirmed public context", async (t) => {
  const prompts: string[] = [];
  const keys = vault();
  const f = await openFixture(
    () => {},
    (file) =>
      new LegacyApiProviders(file, keys, async (url, init) => {
        if (String(url).endsWith("/models"))
          return Response.json({ data: [{ id: model }] });
        const name = new URL(String(url)).hostname.split(".")[0];
        prompts.push(JSON.parse(String(init?.body)).messages[0].content);
        return name === "anthropic"
          ? sse(frames("ORCHID"))
          : Response.json({
              model,
              choices: [
                {
                  finish_reason: "stop",
                  message: { content: name === "gemini" ? "VIOLET" : "LILY" },
                },
              ],
            });
      }),
  );
  t.after(f.close);
  const { sessionId } = await sendCommand(f, "create", {
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId);
  for (const [i, transport] of transports.entries()) {
    const r = await sendCommand(f, "save" + i, {
      type,
      action: "save",
      transport,
      baseUrl: `https://${transport}.invalid/v1`,
      name: transport,
      key: randomUUID(),
    });
    assert("providers" in r && isProviderSettings(r.providers));
    const main = remoteRef(
      r.providers.providers.find((p) => p.transport === transport)!.id,
      model,
    );
    const cmd: Extract<CoraxCommand, { type: "turn.send" }> = {
      type: "turn.send",
      sessionId,
      historySource: "corax",
      messageId: randomUUID(),
      main,
      text: "question " + i,
    } as const;
    const review = await sendCommand(f, "review" + i, {
      type: "agent.handoff",
      sessionId,
      historySource: "corax",
      target: main,
    });
    assert("handoff" in review && isHandoff(review.handoff));
    if (i) {
      assert.equal(
        (await sendCommand(f, "unconfirmed" + i, cmd)).error?.code,
        "handoff_required",
      );
      assert.equal(prompts.length, i);
    }
    const finished = waitForMessage(
      f.socket,
      (m) => (m.event as { type?: string })?.type === "turn.completed",
    );
    const started = await sendCommand(f, "send" + i, {
      ...cmd,
      handoff: review.handoff.digest,
    });
    assert(started.ok, started.error?.code);
    await finished;
  }
  assert.equal(prompts.length, 3);
  assert.match(prompts[1], /ORCHID/);
  assert.match(prompts[2], /VIOLET/);
  assert.equal(f.codex.turnStarts, 0);
});

test("Gemini public model import is scoped, rejects linked settings, preserves other sources and never becomes an execution target", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "corax-gemini-"));
  const dir = join(home, ".gemini");
  mkdirSync(dir);
  const file = join(dir, "settings.json");
  const secret = randomUUID();
  writeFileSync(
    file,
    JSON.stringify({ model: { name: "gemini-2.5-pro" }, other: secret }),
  );
  const item = configuredGemini(home, process.execPath);
  assert(item);
  let candidates = [item];
  const api = new LegacyApiProviders(
    join(home, "history.sqlite"),
    vault(),
    async () => {
      throw Error("unexpected request");
    },
    undefined,
    async () => candidates,
  );
  t.after(() => {
    api.close();
    rmSync(home, { recursive: true, force: true });
  });
  const read = async () => {
    const result = await api.command(
      { type, action: "discover-local" },
      () => false,
    );
    assert("providerDiscovery" in result && result.providerDiscovery);
    assert(!JSON.stringify(result).includes(secret));
    const cmd = {
      type,
      action: "import-local",
      discoveryId: result.providerDiscovery.discoveryId,
      sources: candidates.map((c) => c.id),
    } as const;
    assert(isProviderCommand(cmd));
    assert((await api.command(cmd, () => false)).ok);
  };
  await read();
  assert.equal(api.settings().providers.length, 0);
  assert.equal(
    api.settings().localProviders?.[0].modelAgents?.[item.models[0]].agentId,
    "gemini",
  );
  candidates = [{ ...item, id: "claude-code", name: "Claude Code" }];
  await read();
  assert.equal(api.settings().localProviders?.length, 2);
  writeFileSync(file, "{");
  assert.deepEqual(localCatalogs(candidates, home, home), candidates);
  if (process.platform !== "win32") {
    rmSync(file);
    symlinkSync(join(home, "other"), file);
    writeFileSync(
      join(home, "other"),
      JSON.stringify({ model: { name: "gemini-pro" } }),
    );
    assert.equal(configuredGemini(home, process.execPath), undefined);
  }
});
