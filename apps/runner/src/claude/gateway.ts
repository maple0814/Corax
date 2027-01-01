import { protectToolOutputs } from "../extensions/output-policy.js";
import { isolatedRequest, isolatedEvent } from "../antigravity/relay.js";
import {
  grokRequest,
  validateGrokEvent,
  type grokAccount,
} from "../grok/relay.js";
import { providerEvents } from "../providers/event-stream.js";
import { parseProviderJson } from "../providers/response-fields.js";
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
  mcpOutput?: import("@corax/protocol").ManagedSettings["mcpOutput"];
  base: string;
  transport?: import("@corax/protocol").ProviderTransport;
  key: string;
  model: string;
  activeSignal: AbortSignal;
  check: () => void;
  request: typeof fetch;
};
// The runtime receives only a loopback credential. Each request also needs an active turn.
type Protocol = "responses" | "messages" | "gemini";
export async function messagesGateway(
  binding: ClaudeBinding,
  signal: AbortSignal,
  protocol: Protocol = "messages",
) {
  const gateway = await sessionGateway(protocol);
  try {
    const turn = gateway.activate({ ...binding, activeSignal: signal });
    return { ...gateway, delivered: turn.delivered };
  } catch (error) {
    await gateway.close();
    throw error;
  }
}

export async function sessionGateway(
  protocol: Protocol,
  grok?: { model: string; account: Awaited<ReturnType<typeof grokAccount>> },
  isolated = false,
) {
  const token = randomUUID();
  let current: ReturnType<typeof authorize> | undefined;
  const historyMarkers = new Set<string>();
  function authorize(
    binding: ClaudeBinding,
    marker?: string,
    onFailure?: () => void,
  ) {
    const { model, key } = binding;
    const base = providerUrl(binding.base);
    if (!base || !isRemoteModel(model) || !key || key.length < 6)
      throw Error("invalid_binding");
    const geminiPath =
      "/v1beta/models/" + encodeURIComponent(model) + ":streamGenerateContent";
    const path =
      protocol === "responses"
        ? "/v1/responses"
        : protocol === "gemini"
          ? geminiPath
          : "/v1/messages";
    const endpoint =
      protocol === "responses"
        ? base + "/responses"
        : protocol === "gemini"
          ? base.replace(/\/v1beta(?:\/openai)?$/, "") + geminiPath + "?alt=sse"
          : base + "/messages";
    const controller = new AbortController();
    const active = AbortSignal.any([binding.activeSignal, controller.signal]);
    let count = 0;
    let forwarded = 0;
    async function forward(req: IncomingMessage, res: ServerResponse) {
      if (
        req.method !== "POST" ||
        req.url?.split("?")[0] !== path ||
        (protocol === "responses"
          ? req.headers.authorization !== "Bearer " + token
          : req.headers[
              protocol === "gemini" ? "x-goog-api-key" : "x-api-key"
            ] !== token) ||
        req.headers.origin ||
        ++count > (isolated ? 1 : 64)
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
        (protocol === "gemini"
          ? !Array.isArray(payload.contents)
          : payload.model !== model ||
            !Array.isArray(
              protocol === "responses" ? payload.input : payload.messages,
            ) ||
            payload.stream !== true) ||
        raw.includes(token)
      )
        throw Error("invalid_request");
      const filtered = protectToolOutputs(payload, protocol, binding.mcpOutput);
      if (filtered) raw = JSON.stringify(payload);
      if (grok) raw = grokRequest(payload);
      if (isolated) raw = isolatedRequest(payload, model);
      if (marker) {
        // Every tool continuation carries the original user input. Reject a delayed
        // request from a previous turn even if it opens a new socket during this one.
        const input =
          protocol === "responses"
            ? payload.input
            : protocol === "gemini"
              ? payload.contents
              : payload.messages;
        if (
          !Array.isArray(input) ||
          !input.some(
            (item) =>
              record(item) &&
              item.role === "user" &&
              JSON.stringify(item).includes(marker),
          )
        )
          throw Error("turn_mismatch");
        raw = raw.replace(/\[corax-turn:[a-f0-9-]{36}\]\\n/g, (value) =>
          historyMarkers.has(value.slice(0, -2)) ? "" : value,
        );
        if (raw.includes(marker)) throw Error("turn_mismatch");
      }
      binding.check();
      active.throwIfAborted();
      const disconnected = new AbortController();
      const requestSignal = AbortSignal.any([
        active,
        disconnected.signal,
        AbortSignal.timeout(180000),
      ]);
      res.once("close", () => disconnected.abort());
      try {
        await stream(endpoint, requestSignal, raw, res);
      } catch (error) {
        if (!active.aborted) onFailure?.();
        throw error;
      }
    }
    async function stream(
      endpoint: string,
      requestSignal: AbortSignal,
      raw: string,
      res: ServerResponse,
    ) {
      const response = await binding.request(endpoint, {
        method: "POST",
        redirect: "error",
        signal: requestSignal,
        headers: {
          "content-type": "application/json",
          ...(protocol === "gemini"
            ? { "x-goog-api-key": key }
            : protocol === "messages"
              ? messagesHeaders(key)
              : {}),
          ...(protocol === "responses"
            ? { Authorization: `Bearer ${key}` }
            : {}),
        },
        body: raw,
      });
      if (
        !response.ok ||
        !response.body ||
        !response.headers
          .get("content-type")
          ?.toLowerCase()
          .startsWith("text/event-stream")
      ) {
        await response.body?.cancel();
        throw Error("provider_rejected");
      }
      let size = 0;
      let started = false;
      let finished = false;
      for await (const data of providerEvents(response.body, requestSignal)) {
        active.throwIfAborted();
        binding.check();
        size += Buffer.byteLength(data);
        if (size > 4194304 || data.includes(key))
          throw Error("invalid_response");
        const event = parseProviderJson(data, key);
        if (!record(event) || event.error) throw Error("invalid_response");
        if (grok) validateGrokEvent(event);
        const kind = event.type;
        if (
          protocol !== "gemini" &&
          (typeof kind !== "string" || !/^[a-zA-Z0-9._-]{1,100}$/.test(kind))
        )
          throw Error("invalid_event");
        let done: boolean;
        if (protocol === "responses") {
          if (
            record(event.response) &&
            event.response.model !== undefined &&
            event.response.model !== model
          )
            throw Error("invalid_model");
          if (kind === "response.created")
            started = record(event.response) && event.response.model === model;
          if (
            !started ||
            kind === "response.failed" ||
            kind === "response.incomplete"
          )
            throw Error("invalid_response");
          done =
            kind === "response.completed" &&
            record(event.response) &&
            event.response.model === model &&
            event.response.status === "completed";
        } else if (protocol === "messages") {
          if (kind === "ping") continue;
          if (kind === "message_start")
            started = record(event.message) && event.message.model === model;
          if (!started || kind === "error") throw Error("invalid_response");
          if (kind === "message_delta")
            finished =
              record(event.delta) &&
              typeof event.delta.stop_reason === "string";
          done = kind === "message_stop" && finished;
        } else {
          const candidate =
            Array.isArray(event.candidates) && event.candidates[0];
          if (event.modelVersion !== model || !record(candidate))
            throw Error("invalid_response");
          done =
            candidate.finishReason === "STOP" ||
            candidate.finishReason === "MAX_TOKENS";
        }
        if (!res.headersSent) {
          binding.check();
          res.writeHead(200, { "content-type": "text/event-stream" });
        }
        const forwardedData = isolated ? isolatedEvent(event) : data;
        const name = protocol === "gemini" ? "" : "event: " + kind + "\n";
        if (
          !res.write(
            name +
              "data: " +
              forwardedData.replaceAll("\n", "\ndata: ") +
              "\n\n",
          )
        )
          await once(res, "drain", { signal: requestSignal });
        if (done) {
          binding.check();
          forwarded++;
          res.end();
          return;
        }
      }
      throw Error("incomplete_stream");
    }
    return {
      forward,
      delivered: () => forwarded > 0,
      end: () => controller.abort(),
    };
  }
  const server = createServer(
    { requestTimeout: 30000, headersTimeout: 10000 },
    (req, res) => {
      if (
        grok &&
        req.method === "GET" &&
        !req.headers.origin &&
        req.headers.authorization === "Bearer " + token &&
        (req.url === "/v1/api-key" || req.url === "/v1/models")
      ) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(
          JSON.stringify(
            req.url === "/v1/models"
              ? {
                  object: "list",
                  data: [
                    {
                      id: grok.model,
                      object: "model",
                      created: 0,
                      owned_by: "xai",
                    },
                  ],
                }
              : grok.account,
          ),
        );
        return;
      }
      const owner = current;
      if (!owner) {
        res.writeHead(403);
        res.end();
        return;
      }
      void owner.forward(req, res).catch(() => {
        if (res.headersSent || res.destroyed) return res.destroy();
        res.writeHead(400, { "content-type": "application/json" });
        res.end(
          '{"type":"error","error":{"type":"invalid_request_error","message":"request_rejected"}}',
        );
      });
    },
  );
  server.maxConnections = 8;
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
    activate(binding: ClaudeBinding, marker?: string, onFailure?: () => void) {
      if (current || !server.listening) throw Error("invalid_binding");
      const turn = authorize(binding, marker, onFailure);
      if (marker) {
        if (historyMarkers.size >= 1024) throw Error("session_limit");
        historyMarkers.add(marker);
      }
      current = turn;
      return {
        delivered: turn.delivered,
        end() {
          if (current === turn) current = undefined;
          turn.end();
        },
      };
    },
    async close() {
      current?.end();
      current = undefined;
      const done = once(server, "close");
      server.close();
      server.closeAllConnections();
      await done;
    },
  };
}
