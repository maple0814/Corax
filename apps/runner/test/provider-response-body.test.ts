import assert from "node:assert/strict";
import test from "node:test";
import { catalog, completion } from "../src/providers/compatible.js";

const limit = 1024 * 1024;

function responseFromChunks(
  chunks: readonly Uint8Array[],
  onCancel: () => void,
  onPull: () => void,
) {
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      onPull();
      if (index < chunks.length) controller.enqueue(chunks[index++]);
      else controller.close();
    },
    cancel() {
      onCancel();
    },
  });
  return new Response(body, { status: 200 });
}

test("provider response accepts legal JSON at the byte limit across chunks", async () => {
  const prefix = JSON.stringify({ data: [{ id: "model-one" }] });
  const body = `${prefix}${" ".repeat(limit - Buffer.byteLength(prefix))}`;
  assert.equal(Buffer.byteLength(body), limit);
  const bytes = new TextEncoder().encode(body);
  let cancelled = 0;
  let pulls = 0;
  const models = await catalog(
    "https://provider.example/v1",
    "secret",
    new AbortController().signal,
    async () =>
      responseFromChunks(
        [bytes.slice(0, 17), bytes.slice(17, 513), bytes.slice(513)],
        () => cancelled++,
        () => pulls++,
      ),
  );
  assert.deepEqual(models, ["model-one"]);
  assert.equal(cancelled, 0);
  assert(pulls >= 3);
});

test("provider response decodes UTF-8 split across chunks and cancels after normal completion", async () => {
  const body = JSON.stringify({
    choices: [
      {
        finish_reason: "stop",
        message: { content: "中文响应 🌌" },
      },
    ],
  });
  const bytes = new TextEncoder().encode(body);
  const marker = bytes.findIndex((value, index) => value >= 0x80 && index > 0);
  assert(marker > 0);
  let cancelled = 0;
  const result = await completion(
    "https://provider.example/v1",
    "secret",
    "model-one",
    "prompt",
    new AbortController().signal,
    async () =>
      responseFromChunks(
        [bytes.slice(0, marker + 1), bytes.slice(marker + 1)],
        () => cancelled++,
        () => undefined,
      ),
  );
  assert.equal(result, "中文响应 🌌");
  assert.equal(cancelled, 0);
});

test("provider response rejects a legal JSON body over the byte limit and cancels the reader", async () => {
  const prefix = JSON.stringify({ data: [{ id: "model-one" }] });
  const body = `${prefix}${" ".repeat(limit - Buffer.byteLength(prefix) + 1)}`;
  assert.equal(Buffer.byteLength(body), limit + 1);
  const bytes = new TextEncoder().encode(body);
  let cancelled = 0;
  let pulls = 0;
  await assert.rejects(
    catalog(
      "https://provider.example/v1",
      "secret",
      new AbortController().signal,
      async () =>
        responseFromChunks(
          [bytes.slice(0, limit), bytes.slice(limit), Uint8Array.of(0x20)],
          () => cancelled++,
          () => pulls++,
        ),
    ),
    /provider_response/,
  );
  assert.equal(cancelled, 1);
  assert(pulls >= 2);
});
