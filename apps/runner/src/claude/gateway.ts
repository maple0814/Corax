import { messagesHeaders } from "../providers/anthropic.js";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { record, providerUrl, isRemoteModel } from "@corax/protocol";
export type ClaudeBinding = {
  base: string;
  transport?: import("@corax/protocol").ProviderTransport;
  key: string;
  model: string;
  activeSignal: AbortSignal;
  check: () => void;
  request: typeof fetch;
};
// Only a turn-scoped token enters the CLI and its tools. Never forward client-supplied routing or auth headers.
export async function messagesGateway(
  binding: ClaudeBinding,
  signal: AbortSignal,
) {
  const { model, key } = binding;
  const base = providerUrl(binding.base);
  if (!base || !isRemoteModel(model) || !key || key.length < 6)
    throw Error("invalid_binding");
  const endpoint =
    binding.transport === "anthropic"
      ? base + "/messages"
      : base.replace(/\/v1$/, "") + "/v1/messages";
  const token = randomUUID();
  const controller = new AbortController();
  const active = AbortSignal.any([signal, controller.signal]);
  let count = 0;
  async function forward(req: IncomingMessage, res: ServerResponse) {
    if (
      req.method !== "POST" ||
      req.url?.split("?")[0] !== "/v1/messages" ||
      req.headers["x-api-key"] !== token ||
      req.headers.origin ||
      ++count > 64
    )
      throw Error("invalid_request");
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 4194304) throw Error("input_limit");
    }
    const payload: unknown = JSON.parse(raw);
    if (
      !record(payload) ||
      payload.model !== model ||
      !Array.isArray(payload.messages) ||
      payload.stream !== true ||
      raw.includes(token)
    )
      throw Error("invalid_request");
    binding.check();
    active.throwIfAborted();
    const response = await binding.request(endpoint, {
      method: "POST",
      redirect: "error",
      signal: active,
      headers: {
        "content-type": "application/json",
        ...messagesHeaders(key),
        ...(binding.transport === "anthropic"
          ? {}
          : { Authorization: `Bearer ${key}` }),
      },
      body: raw,
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw Error("provider_rejected");
    }
    const reader = response.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        size += next.value.length;
        if (size > 4194304) throw Error("response_limit");
        parts.push(next.value);
      }
    } finally {
      await reader.cancel();
    }
    const bytes = Buffer.concat(parts);
    binding.check();
    if (!bytes.length || bytes.includes(key)) throw Error("invalid_response");
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(bytes);
  }
  const server = createServer((req, res) => {
    void forward(req, res).catch(() => {
      res.writeHead(400, { "content-type": "application/json" });
      res.end(
        '{"type":"error","error":{"type":"invalid_request_error","message":"request_rejected"}}',
      );
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") {
    server.close();
    throw Error("listen_failed");
  }
  return {
    base: `http://127.0.0.1:${address.port}`,
    token,
    async close() {
      controller.abort();
      const done = once(server, "close");
      server.close();
      server.closeAllConnections();
      await done;
    },
  };
}
