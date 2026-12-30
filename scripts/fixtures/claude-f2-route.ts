import { randomUUID } from "node:crypto";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { once } from "node:events";
import {
  isApiKey,
  isRemoteModel,
  providerUrl,
  record,
  shortText,
} from "@corax/protocol";

export type ClaudeRoute = {
  protocol: "offline" | "api2-messages" | "api2-chat";
  endpoint: string;
  model: string;
  key: string;
};
export const version = "2.1.335";
export function claudeRoute({
  api2,
  key2,
  model2,
}: {
  api2: string;
  key2: string;
  model2: string;
}): Omit<ClaudeRoute, "protocol"> {
  const base = providerUrl(api2);
  if (
    !base?.startsWith("https://") ||
    !isApiKey(key2) ||
    key2.length < 6 ||
    base.includes(key2) ||
    !isRemoteModel(model2) ||
    model2.includes(key2) ||
    !/^deepseek[-.]/i.test(model2)
  )
    throw Error("invalid_route");
  return {
    endpoint: base.replace(/\/v1$/, "") + "/v1/messages",
    model: model2,
    key: key2,
  };
}
export function resultText(value: unknown, model: string) {
  if (
    !record(value) ||
    value.type !== "result" ||
    value.subtype !== "success" ||
    value.is_error !== false ||
    value.num_turns !== 1 ||
    !Array.isArray(value.permission_denials) ||
    value.permission_denials.length ||
    !record(value.modelUsage) ||
    Object.keys(value.modelUsage).length !== 1 ||
    !Object.hasOwn(value.modelUsage, model) ||
    !shortText(value.result, 4096)
  )
    throw Error("invalid_cli_result");
  return value.result;
}
async function requestPayload(
  req: IncomingMessage,
  model: string,
  prompt: string,
) {
  let raw = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 65536) throw Error("input_limit");
  }
  const body: unknown = JSON.parse(raw);
  if (
    !record(body) ||
    body.model !== model ||
    !Array.isArray(body.messages) ||
    body.messages.length !== 1 ||
    !record(body.messages[0]) ||
    body.messages[0].role !== "user" ||
    (body.tools !== undefined &&
      (!Array.isArray(body.tools) || body.tools.length))
  )
    throw Error("request_mismatch");
  const content: unknown = body.messages[0].content;
  const text =
    Array.isArray(content) &&
    content.length === 1 &&
    record(content[0]) &&
    content[0].type === "text"
      ? content[0].text
      : content;
  if (typeof text !== "string" || text.trim() !== prompt.trim())
    throw Error("prompt_mismatch");
  // Do not send machine metadata, credentials, or the CLI's environment context.
  return {
    model,
    stream: body.stream === true,
    max_tokens: 1024,
    messages: [{ role: "user", content: text }],
  };
}
export async function oneMessage(
  route: ClaudeRoute,
  prompt: string,
  signal: AbortSignal,
  request = fetch,
) {
  const token = randomUUID();
  const counts = { forwarded: 0, status: 0, rejected: 0, completed: 0 };
  const controller = new AbortController();
  const active = AbortSignal.any([signal, controller.signal]);
  async function forward(req: IncomingMessage, res: ServerResponse) {
    if (
      req.method !== "POST" ||
      req.url?.split("?")[0] !== "/v1/messages" ||
      req.headers["x-api-key"] !== token ||
      req.headers["anthropic-version"] !== "2023-06-01"
    )
      throw Error("request_mismatch");
    const payload = await requestPayload(req, route.model, prompt);
    active.throwIfAborted();
    if (counts.forwarded) throw Error("duplicate");
    counts.forwarded++;
    const response = await request(route.endpoint, {
      method: "POST",
      redirect: "error",
      signal: active,
      headers: {
        "content-type": "application/json",
        "anthropic-version": "2023-06-01",
        "x-api-key": route.key,
        Authorization: `Bearer ${route.key}`,
      },
      body: JSON.stringify(payload),
    });
    counts.status = response.status;
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw Error("provider_rejected");
    }
    const reader = response.body.getReader();
    let size = 0;
    const data: Uint8Array[] = [];
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        size += chunk.value.byteLength;
        if (size > 1048576) throw Error("response_limit");
        data.push(chunk.value);
      }
    } finally {
      await reader.cancel();
    }
    const bytes = Buffer.concat(data);
    if (!bytes.length || bytes.includes(route.key))
      throw Error("invalid_response");
    res.writeHead(200, {
      "Content-Type": payload.stream ? "text/event-stream" : "application/json",
    });
    res.end(bytes);
    counts.completed++;
  }
  const server = createServer((req, res) => {
    void forward(req, res).catch(() => {
      counts.rejected++;
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(
        '{"type":"error","error":{"type":"invalid_request_error","message":"request_rejected"}}',
      );
    });
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("listen_failed");
  return {
    counts,
    token,
    base: `http://127.0.0.1:${address.port}`,
    async close() {
      controller.abort();
      const done = once(server, "close");
      server.close();
      server.closeAllConnections();
      await done;
    },
  };
}

export function paymentGuard(raw: string) {
  const text = raw.trim();
  const wrapped =
    /^\x60\x60\x60(?:javascript|js)?\r?\n([^\r\n]+)\r?\n\x60\x60\x60$/.exec(
      text,
    );
  const line = (wrapped?.[1] ?? text).trim();
  if (
    !/^if[ \t]*\([ \t]*seen[ \t]*\([ \t]*id[ \t]*\)[ \t]*\)[ \t]*return[ \t]+(['"])duplicate\1[ \t]*;?$/.test(
      line,
    )
  )
    throw Error("candidate_mismatch");
  return "if (seen(id)) return 'duplicate';";
}
