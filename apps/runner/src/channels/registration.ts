import {
  channelId,
  emptyChannel,
  isChannelConfig,
  record,
  validChannelSecret,
  type LarkKind,
  type ChannelResult,
} from "@corax/protocol";
import { checked, token, type Call } from "./api.js";
import { ChannelFailure } from "./store.js";

type Attempt = {
  kind: LarkKind;
  id: string;
  device: string;
  view: NonNullable<ChannelResult["challenge"]>;
  next: number;
  brand: LarkKind;
  timer: NodeJS.Timeout;
};
export class Registration {
  private active?: Attempt;
  private starting?: string;
  constructor(
    private send: Call,
    private signal: AbortSignal,
  ) {}
  private async request(brand: LarkKind, fields: Record<string, string>) {
    const host =
      brand === "feishu" ? "accounts.feishu.cn" : "accounts.larksuite.com";
    return checked(
      await this.send(
        host,
        "/oauth/v1/app/registration",
        this.signal,
        new URLSearchParams(fields),
      ),
    );
  }
  cancel(id?: string) {
    if (!id || this.starting === id) this.starting = undefined;
    if (this.active && (!id || id === this.active.id)) {
      clearTimeout(this.active.timer);
      this.active = undefined;
    }
  }
  async begin(kind: LarkKind, id: string) {
    this.cancel();
    this.starting = id;
    const res = await this.request("feishu", {
      action: "begin",
      archetype: "PersonalAgent",
      auth_method: "client_secret",
      request_user_info: "open_id tenant_brand",
    });
    this.signal.throwIfAborted();
    if (this.starting !== id) throw new ChannelFailure("channel_expired");
    this.starting = undefined;
    if (
      !token(res.device_code) ||
      typeof res.user_code !== "string" ||
      !/^[\w-]{4,128}$/.test(res.user_code) ||
      res.error ||
      (res.code !== undefined && res.code !== 0)
    )
      throw new ChannelFailure("channel_auth");
    const ttl = res.expire_in ?? res.expires_in;
    const ms =
      typeof ttl === "number" && Number.isInteger(ttl) && ttl > 0
        ? Math.min(ttl, 600) * 1000
        : 600000;
    const interval =
      typeof res.interval === "number" && Number.isInteger(res.interval)
        ? Math.max(2, Math.min(res.interval, 60))
        : 5;
    const view = { code: res.user_code, expires: Date.now() + ms, interval };
    this.active = {
      kind,
      id,
      device: res.device_code,
      brand: "feishu",
      view,
      next: Date.now() + interval * 1000,
      timer: setTimeout(() => this.cancel(id), ms).unref(),
    };
  }
  async poll(kind: LarkKind, id: string) {
    const a = this.active;
    if (!a || a.id !== id || a.kind !== kind || Date.now() >= a.view.expires)
      throw new ChannelFailure("channel_expired");
    if (Date.now() < a.next) return { challenge: a.view };
    const res = await this.request(a.brand, {
      action: "poll",
      device_code: a.device,
    });
    if (this.active !== a || Date.now() >= a.view.expires)
      throw new ChannelFailure("channel_expired");
    const info = record(res.user_info) ? res.user_info : undefined;
    if (info?.tenant_brand && info.tenant_brand !== kind)
      throw new ChannelFailure("channel_brand");
    if (res.error === "expired_token" || res.error === "invalid_grant")
      throw new ChannelFailure("channel_expired");
    if (
      res.error &&
      res.error !== "authorization_pending" &&
      res.error !== "slow_down"
    )
      throw new ChannelFailure("channel_auth");
    if (res.error === "slow_down")
      a.view.interval = Math.min(60, a.view.interval + 5);
    a.next = Date.now() + a.view.interval * 1000;
    if (info?.tenant_brand === "lark" && a.brand !== "lark") {
      a.brand = "lark";
      return { challenge: a.view };
    }
    if (res.error || (!res.client_id && res.code === 0))
      return { challenge: a.view };
    const config = {
      ...emptyChannel(kind),
      appId: res.client_id,
      users: channelId(kind, false, info?.open_id) ? [info.open_id] : [],
    };
    if (
      a.brand !== kind ||
      !isChannelConfig(config) ||
      !validChannelSecret(kind, res.client_secret) ||
      (res.code !== undefined && res.code !== 0)
    )
      throw new ChannelFailure("channel_auth");
    this.cancel(id);
    return { config, secret: res.client_secret };
  }
}
