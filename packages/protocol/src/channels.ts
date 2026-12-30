import { isProviderId, isRemoteRef } from "./model-ref.js";
export const channelKinds = ["feishu", "lark", "dingtalk", "telegram"] as const;
export type ChannelKind = (typeof channelKinds)[number];
export type LarkKind = "feishu" | "lark";
export function isLarkKind(kind: unknown): kind is LarkKind {
  return kind === "feishu" || kind === "lark";
}
export function isChannelKind(kind: unknown): kind is ChannelKind {
  return isLarkKind(kind) || kind === "dingtalk" || kind === "telegram";
}
export type ChannelConfig = {
  kind: ChannelKind;
  appId: string;
  enabled: boolean;
  model: string;
  restricted: boolean;
  users: string[];
  groups: string[];
  noMention: string[];
  threaded: boolean;
};
export function emptyChannel(kind: ChannelKind): ChannelConfig {
  return {
    kind,
    appId: "",
    enabled: false,
    model: "",
    restricted: true,
    users: [],
    groups: [],
    noMention: [],
    threaded: false,
  };
}
export const channelErrors = [
  "channel_invalid",
  "channel_auth",
  "channel_network",
  "channel_response",
  "channel_storage",
  "channel_vault",
  "channel_cleanup",
  "channel_stale",
  "channel_busy",
  "channel_model",
  "channel_send",
  "channel_expired",
  "channel_brand",
  "channel_webhook",
  "channel_limit",
  "channel_unknown",
] as const;
export type ChannelError = (typeof channelErrors)[number];
export function isChannelError(value: unknown): value is ChannelError {
  return channelErrors.some((x) => x === value);
}
export type ChannelState =
  "offline" | "connecting" | "online" | "retrying" | "failed";
export type ChannelEntry = {
  id: string;
  config: ChannelConfig;
  state: ChannelState;
  error?: ChannelError;
  lastMessage?: number;
  blockedUsers: string[];
  blockedGroups: string[];
};
export type ChannelCommand = { type: "channel.manage" } & (
  | { action: "list" | "cleanup" }
  | {
      action: "test" | "save";
      config: ChannelConfig;
      expected: string;
      secret: string;
    }
  | { action: "detect"; kind: "telegram"; expected: string; secret: string }
  | {
      action: "remove" | "restart" | "disable";
      kind: ChannelKind;
      expected: string;
    }
  | { action: "begin" | "poll" | "cancel"; kind: LarkKind; attempt: string }
);
export type ChannelResult = {
  version: 1;
  action: ChannelCommand["action"];
  entries: ChannelEntry[];
  pending: boolean;
  users?: string[];
  challenge?: { code: string; interval: number; expires: number };
};
function object(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}
export function channelId(
  kind: ChannelKind,
  group: boolean,
  x: unknown,
): x is string {
  if (typeof x !== "string" || x.length > 128) return false;
  if (kind === "telegram")
    return (
      (group ? /^-[1-9]\d{0,15}$/ : /^[1-9]\d{0,15}$/).test(x) &&
      Number.isSafeInteger(Number(x))
    );
  if (kind === "dingtalk")
    return (group ? /^cid[\w+/=-]+$/ : /^[\w.+=@/-]+$/).test(x);
  return (group ? /^oc_[\w-]+$/ : /^ou_[\w-]+$/).test(x);
}
function ids(kind: ChannelKind, group: boolean, x: unknown, max = 50) {
  return (
    Array.isArray(x) &&
    x.length <= max &&
    new Set(x).size === x.length &&
    x.every((id) => channelId(kind, group, id))
  );
}
export function validChannelSecret(kind: ChannelKind, x: unknown): x is string {
  return (
    typeof x === "string" &&
    (kind === "telegram"
      ? /^\d{5,16}:[a-zA-Z0-9_-]{20,128}$/
      : /^[!-~]{6,512}$/
    ).test(x)
  );
}
export function isChannelConfig(x: unknown): x is ChannelConfig {
  if (
    !object(x) ||
    Object.keys(x).length !== 9 ||
    !isChannelKind(x.kind) ||
    typeof x.appId !== "string"
  )
    return false;
  if (
    x.kind === "telegram"
      ? x.appId !== ""
      : !(x.kind === "dingtalk" ? /^[\w-]{3,128}$/ : /^cli_[\w-]{2,120}$/).test(
          x.appId,
        )
  )
    return false;
  return (
    typeof x.enabled === "boolean" &&
    typeof x.restricted === "boolean" &&
    typeof x.threaded === "boolean" &&
    (isRemoteRef(x.model) || (!x.enabled && x.model === "")) &&
    ids(x.kind, false, x.users) &&
    ids(x.kind, true, x.groups) &&
    ids(x.kind, true, x.noMention, isLarkKind(x.kind) ? 50 : 0) &&
    (!x.threaded || isLarkKind(x.kind))
  );
}
export function isChannelCommand(x: unknown): x is ChannelCommand {
  if (!object(x) || x.type !== "channel.manage") return false;
  const n = Object.keys(x).length;
  switch (x.action) {
    case "list":
    case "cleanup":
      return n === 2;
    case "begin":
    case "poll":
    case "cancel":
      return n === 4 && isLarkKind(x.kind) && isProviderId(x.attempt);
    case "restart":
    case "remove":
    case "disable":
      return n === 4 && isChannelKind(x.kind) && isProviderId(x.expected);
    case "test":
    case "save":
    case "detect": {
      const kind =
        x.action === "detect"
          ? x.kind === "telegram"
            ? x.kind
            : undefined
          : isChannelConfig(x.config)
            ? x.config.kind
            : undefined;
      return (
        n === 5 &&
        !!kind &&
        (x.expected === "" || isProviderId(x.expected)) &&
        (validChannelSecret(kind, x.secret) ||
          (x.secret === "" && !!x.expected))
      );
    }
    default:
      return false;
  }
}
function entry(x: unknown): x is ChannelEntry {
  if (!object(x) || !isChannelConfig(x.config) || !isProviderId(x.id))
    return false;
  return (
    Object.keys(x).every((k) =>
      [
        "id",
        "config",
        "state",
        "error",
        "lastMessage",
        "blockedUsers",
        "blockedGroups",
      ].includes(k),
    ) &&
    ["offline", "connecting", "online", "retrying", "failed"].some(
      (s) => s === x.state,
    ) &&
    (x.config.enabled || x.state === "offline") &&
    (x.error === undefined || isChannelError(x.error)) &&
    (x.lastMessage === undefined || timestamp(x.lastMessage)) &&
    ids(x.config.kind, false, x.blockedUsers, 10) &&
    ids(x.config.kind, true, x.blockedGroups, 10)
  );
}
function timestamp(x: unknown) {
  return typeof x === "number" && Number.isSafeInteger(x) && x > 0 && x < 1e14;
}
export function isChannelResult(x: unknown): x is ChannelResult {
  if (
    !object(x) ||
    x.version !== 1 ||
    typeof x.pending !== "boolean" ||
    !Array.isArray(x.entries) ||
    x.entries.length > 4 ||
    !x.entries.every(entry) ||
    new Set(x.entries.map((e) => e.config.kind)).size !== x.entries.length
  )
    return false;
  const n = Object.keys(x).length;
  if (x.action === "detect") return n === 5 && ids("telegram", false, x.users);
  if (x.action === "poll" && x.challenge !== undefined) {
    const c = x.challenge;
    return (
      n === 5 &&
      object(c) &&
      Object.keys(c).length === 3 &&
      typeof c.code === "string" &&
      /^[\w-]{4,128}$/.test(c.code) &&
      timestamp(c.expires) &&
      typeof c.interval === "number" &&
      Number.isInteger(c.interval) &&
      c.interval >= 2 &&
      c.interval <= 60
    );
  }
  return (
    n === 4 &&
    [
      "list",
      "begin",
      "save",
      "test",
      "cleanup",
      "remove",
      "restart",
      "disable",
      "cancel",
      "poll",
    ].some((a) => a === x.action)
  );
}
