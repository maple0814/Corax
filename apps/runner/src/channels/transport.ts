import { WebSocket } from "ws";
import protobuf from "protobufjs";
import { setTimeout as delay } from "node:timers/promises";
import { record, type ChannelKind } from "@corax/protocol";
import { dingTopic, parse, token, type BotApi, type Incoming } from "./api.js";
import { dingMessage, telegramMessage, larkMessage } from "./messages.js";
import { ChannelFailure } from "./store.js";

// Lark pbbp2 wire field numbers (Node SDK 1.78). Preserve uint64 IDs on ACK.
const Frame = protobuf
  .parse(
    `syntax = "proto2";
message Header {required string key=1;required string value=2;}
message Frame {required uint64 seqId=1; required uint64 logId=2; required int32 service=3; required int32 method=4; repeated Header headers=5;optional string payloadEncoding=6;optional string payloadType=7;optional bytes payload=8;optional string logIdNew=9;}`,
  )
  .root.lookupType("Frame");
type Accept = (message: Incoming | undefined) => void;
export type Subscribe = (
  api: BotApi,
  bot: string,
  ready: () => void,
  accept: Accept,
) => Promise<void>;
export function gatewayAllowed(kind: ChannelKind, url: URL) {
  const suffix =
    kind === "feishu"
      ? ".feishu.cn"
      : kind === "lark"
        ? ".larksuite.com"
        : ".dingtalk.com";
  return (
    kind !== "telegram" &&
    url.protocol === "wss:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    !url.hash &&
    url.hostname.endsWith(suffix)
  );
}
function dingFrame(
  socket: WebSocket,
  data: Buffer,
  api: BotApi,
  accept: Accept,
) {
  const f = parse(data.toString("utf8"));
  if (!record(f.headers) || !token(f.headers.messageId)) return;
  const { topic, messageId } = f.headers;
  if (f.type === "SYSTEM") {
    if (topic === "disconnect") socket.terminate();
    if (topic === "ping")
      socket.send(
        JSON.stringify({
          code: 200,
          headers: f.headers,
          message: "OK",
          data: f.data,
        }),
      );
  } else if (f.type === "CALLBACK" && topic === dingTopic) {
    accept(dingMessage(f.data, api.config.appId));
    socket.send(
      JSON.stringify({
        code: 200,
        headers: { messageId, contentType: "application/json" },
        message: "OK",
        data: '{"response":null}',
      }),
    );
  }
}
export class Fragments {
  private parts = new Map<
    string,
    {
      chunks: Map<number, Buffer>;
      total: number;
      size: number;
      expires: number;
    }
  >();
  merge(headers: Map<string, string>, bytes: Uint8Array) {
    const total = Number(headers.get("sum") ?? 1);
    if (total === 1) return Buffer.from(bytes);
    const id = headers.get("message_id");
    const seq = Number(headers.get("seq"));
    if (
      !id ||
      id.length > 256 ||
      !Number.isInteger(total) ||
      total < 2 ||
      total > 32 ||
      !Number.isInteger(seq) ||
      seq < 0 ||
      seq >= total
    )
      return;
    for (const [key, item] of this.parts)
      if (item.expires < Date.now()) this.parts.delete(key);
    if (!this.parts.has(id) && this.parts.size >= 8) return;
    const part = this.parts.get(id) ?? {
      chunks: new Map<number, Buffer>(),
      total,
      size: 0,
      expires: Date.now() + 30000,
    };
    if (part.total !== total || part.chunks.has(seq)) return;
    part.size += bytes.length;
    if (part.size > 524288) {
      this.parts.delete(id);
      return;
    }
    part.chunks.set(seq, Buffer.from(bytes));
    this.parts.set(id, part);
    if (part.chunks.size !== total) return;
    this.parts.delete(id);
    return Buffer.concat(
      [...part.chunks].sort(([a], [b]) => a - b).map(([, chunk]) => chunk),
    );
  }
}
function larkFrame(
  fragments: Fragments,
  socket: WebSocket,
  data: Buffer,
  api: BotApi,
  bot: string,
  accept: Accept,
) {
  const decoded = Frame.decode(data);
  const frame: unknown = Frame.toObject(decoded);
  if (
    !record(frame) ||
    frame.method !== 1 ||
    !Array.isArray(frame.headers) ||
    frame.headers.length > 64 ||
    !(frame.payload instanceof Uint8Array)
  )
    return;
  const headers = new Map<string, string>();
  for (const h of frame.headers) {
    if (!record(h) || !token(h.key) || typeof h.value !== "string") return;
    headers.set(h.key, h.value);
  }
  if (headers.get("type") !== "event") return;
  const body = fragments.merge(headers, frame.payload);
  if (!body) return;
  accept(larkMessage(parse(body.toString("utf8")), bot, api.config.appId));
  const payload = Buffer.from('{"code":200}');
  socket.send(
    Frame.encode({
      ...frame,
      headers: [...frame.headers, { key: "biz_rt", value: "0" }],
      payload,
    }).finish(),
  );
}
const stream: Subscribe = async (api, bot, ready, accept) => {
  const { url, interval } = await api.gateway();
  const ding = api.config.kind === "dingtalk";
  const service = url.searchParams.get("service_id");
  if (
    !gatewayAllowed(api.config.kind, url) ||
    (!ding && (!service || !/^\d{1,9}$/.test(service)))
  )
    throw new ChannelFailure("channel_response");
  api.signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const fragments = new Fragments();
    const socket = new WebSocket(url, {
      handshakeTimeout: 12000,
      maxPayload: 524288,
      followRedirects: false,
      perMessageDeflate: false,
    });
    const stop = () => socket.terminate();
    api.signal.addEventListener("abort", stop, { once: true });
    let heartbeat: NodeJS.Timeout | undefined;
    let heard = true;
    socket.on("pong", () => {
      heard = true;
    });
    socket.once("open", () => {
      ready();
      heartbeat = setInterval(() => {
        if (socket.readyState !== WebSocket.OPEN) return;
        if (!heard) return stop();
        heard = false;
        if (ding) socket.ping();
        else
          socket.send(
            Frame.encode({
              seqId: 0,
              logId: 0,
              service: Number(service),
              method: 0,
              headers: [{ key: "type", value: "ping" }],
            }).finish(),
          );
      }, interval);
    });
    socket.on("message", (data) => {
      if (
        api.signal.aborted ||
        !Buffer.isBuffer(data) ||
        socket.readyState !== WebSocket.OPEN
      )
        return;
      heard = true;
      try {
        if (ding) dingFrame(socket, data, api, accept);
        else larkFrame(fragments, socket, data, api, bot, accept);
      } catch {
        /* Drop malformed external frames. */
      }
    });
    socket.on("error", stop);
    socket.once("close", () => {
      clearInterval(heartbeat);
      api.signal.removeEventListener("abort", stop);
      if (api.signal.aborted) resolve();
      else reject(new ChannelFailure("channel_network"));
    });
  });
};
export const subscribe: Subscribe = async (api, bot, ready, accept) => {
  if (api.config.kind !== "telegram") return stream(api, bot, ready, accept);
  let offset = 0;
  while (!api.signal.aborted) {
    const items = await api.updates(offset || undefined);
    api.signal.throwIfAborted();
    ready();
    for (const item of items) {
      const id = item.update_id;
      if (typeof id !== "number" || !Number.isSafeInteger(id) || id < 0)
        throw new ChannelFailure("channel_response");
      if (id < offset) continue;
      accept(telegramMessage(item, bot));
      offset = id + 1;
    }
    if (!offset) offset = 1;
    if (!items.length) await delay(500, undefined, { signal: api.signal });
  }
};
