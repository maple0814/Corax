import type { Call } from "./request.js";
export { call, type Call } from "./request.js";
import {
  record,
  channelId,
  isLarkKind,
  type ChannelConfig,
  type ChannelKind,
} from "@corax/protocol";
import { ChannelFailure } from "./store.js";
export function hostOf(kind: ChannelKind) {
  switch (kind) {
    case "feishu":
      return "open.feishu.cn";
    case "lark":
      return "open.larksuite.com";
    case "telegram":
      return "api.telegram.org";
    case "dingtalk":
      return "api.dingtalk.com";
  }
}
export function token(x: unknown): x is string {
  return typeof x === "string" && /^[!-~]{1,4096}$/.test(x);
}
export function checked(x: unknown) {
  if (!record(x)) throw new ChannelFailure("channel_response");
  return x;
}
export function parse(raw: unknown) {
  if (typeof raw !== "string" || raw.length > 524288)
    throw new ChannelFailure("channel_response");
  return checked(JSON.parse(raw));
}
export type Incoming = {
  id: string;
  chat: string;
  user: string;
  group: boolean;
  text: string;
  time: number;
  mention: boolean;
};
export class BotApi {
  readonly host: string;
  constructor(
    readonly config: ChannelConfig,
    private secret: string,
    readonly signal: AbortSignal,
    private send: Call,
  ) {
    this.host = hostOf(config.kind);
  }
  async telegram(
    method: "getMe" | "getUpdates" | "sendMessage",
    body: object = {},
  ) {
    const res = checked(
      await this.send(
        this.host,
        `/bot${this.secret}/${method}`,
        this.signal,
        body,
      ),
    );
    if (res.ok !== true) throw new ChannelFailure("channel_auth");
    return res.result;
  }
  async updates(offset?: number) {
    const items = await this.telegram("getUpdates", {
      limit: 25,
      timeout: offset === undefined ? 0 : 20,
      offset,
    });
    if (!Array.isArray(items) || items.length > 25)
      throw new ChannelFailure("channel_response");
    return items.map(checked);
  }
  async detect() {
    const users = new Set<string>();
    for (const item of await this.updates()) {
      if (
        !record(item.message) ||
        !record(item.message.from) ||
        item.message.from.is_bot !== false
      )
        continue;
      const id = String(item.message.from.id);
      if (channelId("telegram", false, id)) users.add(id);
    }
    return [...users];
  }
  private async access() {
    const ding = this.config.kind === "dingtalk";
    const body = ding
      ? { appKey: this.config.appId, appSecret: this.secret }
      : { app_id: this.config.appId, app_secret: this.secret };
    const res = checked(
      await this.send(
        this.host,
        ding
          ? "/v1.0/oauth2/accessToken"
          : "/open-apis/auth/v3/tenant_access_token/internal",
        this.signal,
        body,
      ),
    );
    const key = ding ? res.accessToken : res.tenant_access_token;
    if (!token(key) || (!ding && res.code !== 0))
      throw new ChannelFailure("channel_auth");
    return key;
  }
  async verify() {
    if (this.config.kind === "telegram") {
      const bot = checked(await this.telegram("getMe"));
      if (
        bot.is_bot !== true ||
        !Number.isSafeInteger(bot.id) ||
        typeof bot.username !== "string" ||
        !/^\w{3,64}$/.test(bot.username)
      )
        throw new ChannelFailure("channel_auth");
      return bot.username;
    }
    const key = await this.access();
    if (this.config.kind === "dingtalk") return this.config.appId;
    const res = checked(
      await this.send(
        this.host,
        "/open-apis/bot/v3/info",
        this.signal,
        undefined,
        { Authorization: `Bearer ${key}` },
      ),
    );
    if (
      res.code !== 0 ||
      !record(res.bot) ||
      !channelId(this.config.kind, false, res.bot.open_id)
    )
      throw new ChannelFailure("channel_auth");
    return res.bot.open_id;
  }
  async gateway() {
    const { kind, appId } = this.config;
    if (isLarkKind(kind)) {
      const data = checked(
        await this.send(
          this.host,
          "/callback/ws/endpoint",
          this.signal,
          { AppID: appId, AppSecret: this.secret },
          { locale: "zh" },
        ),
      );
      if (data.code !== 0) throw new ChannelFailure("channel_auth");
      const result = checked(data.data);
      const seconds = checked(result.ClientConfig).PingInterval;
      if (
        !token(result.URL) ||
        typeof seconds !== "number" ||
        seconds < 1 ||
        seconds > 600
      )
        throw new ChannelFailure("channel_response");
      return { url: new URL(result.URL), interval: seconds * 1000 };
    }
    const res = checked(
      await this.send(
        this.host,
        "/v1.0/gateway/connections/open",
        this.signal,
        {
          clientId: appId,
          clientSecret: this.secret,
          subscriptions: [{ type: "CALLBACK", topic: dingTopic }],
          ua: "corax/1.0",
        },
      ),
    );
    if (!token(res.endpoint) || !token(res.ticket))
      throw new ChannelFailure("channel_auth");
    const url = new URL(res.endpoint);
    url.searchParams.set("ticket", res.ticket);
    return { url, interval: 30000 };
  }
  async reply(msg: Incoming, answer: string) {
    const text = Array.from(answer).slice(0, 3000).join("");
    if (this.config.kind === "telegram") {
      const r = checked(
        await this.telegram("sendMessage", { chat_id: msg.chat, text }),
      );
      if (!Number.isSafeInteger(r.message_id))
        throw new ChannelFailure("channel_send");
      return;
    }
    const key = await this.access();
    this.signal.throwIfAborted();
    if (this.config.kind === "dingtalk") {
      const route = msg.group ? "groupMessages/send" : "oToMessages/batchSend";
      const r = checked(
        await this.send(
          this.host,
          `/v1.0/robot/${route}`,
          this.signal,
          {
            robotCode: this.config.appId,
            ...(msg.group
              ? { openConversationId: msg.chat }
              : { userIds: [msg.user] }),
            msgKey: "sampleText",
            msgParam: JSON.stringify({ content: text }),
          },
          { "x-acs-dingtalk-access-token": key },
        ),
      );
      if (!token(r.processQueryKey)) throw new ChannelFailure("channel_send");
      return;
    }
    const r = checked(
      await this.send(
        this.host,
        `/open-apis/im/v1/messages/${encodeURIComponent(msg.id)}/reply`,
        this.signal,
        {
          msg_type: "text",
          content: JSON.stringify({ text }),
          reply_in_thread: msg.group && this.config.threaded,
        },
        { Authorization: `Bearer ${key}` },
      ),
    );
    if (r.code !== 0) throw new ChannelFailure("channel_send");
  }
}
export const dingTopic = "/v1.0/im/bot/messages/get";
