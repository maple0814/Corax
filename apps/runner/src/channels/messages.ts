import { channelId, record, type ChannelConfig } from "@corax/protocol";
import { parse, token, type Incoming } from "./api.js";
export function telegramMessage(
  item: unknown,
  bot: string,
): Incoming | undefined {
  if (!record(item) || !record(item.message)) return;
  const { message: m } = item;
  if (
    !record(m.chat) ||
    !record(m.from) ||
    m.from.is_bot !== false ||
    m.sender_chat ||
    typeof m.text !== "string" ||
    !Number.isSafeInteger(m.message_id) ||
    typeof m.date !== "number"
  )
    return;
  const chatType = m.chat.type;
  if (
    chatType !== "private" &&
    chatType !== "group" &&
    chatType !== "supergroup"
  )
    return;
  const group = m.chat.type !== "private";
  const mention = new RegExp(`@${bot}\\b`, "i");
  return {
    id: `${m.chat.id}:${m.message_id}`,
    user: String(m.from.id),
    chat: String(m.chat.id),
    group,
    text: m.text.replace(mention, ""),
    time: m.date * 1000,
    mention: mention.test(m.text),
  };
}
export function dingMessage(raw: unknown, appId: string): Incoming | undefined {
  const m = parse(raw);
  if (
    m.msgtype !== "text" ||
    !record(m.text) ||
    typeof m.text.content !== "string" ||
    !token(m.msgId) ||
    !token(m.senderStaffId) ||
    !token(m.conversationId) ||
    typeof m.createAt !== "number" ||
    (m.robotCode && m.robotCode !== appId) ||
    !["1", "2"].some((t) => t === m.conversationType)
  )
    return;
  return {
    id: m.msgId,
    user: m.senderStaffId,
    group: m.conversationType === "2",
    chat: m.conversationId,
    text: m.text.content,
    time: m.createAt,
    mention: m.isInAtList === true,
  };
}
export function larkMessage(
  data: unknown,
  bot: string,
  appId: string,
): Incoming | undefined {
  if (
    !record(data) ||
    !record(data.header) ||
    data.header.event_type !== "im.message.receive_v1" ||
    data.header.app_id !== appId ||
    !record(data.event)
  )
    return;
  const { sender, message: m } = data.event;
  if (
    !record(m) ||
    m.message_type !== "text" ||
    !record(sender) ||
    sender.sender_type !== "user" ||
    !record(sender.sender_id) ||
    !token(sender.sender_id.open_id) ||
    !token(m.message_id) ||
    !/^om_[\w-]+$/.test(m.message_id) ||
    !token(m.chat_id) ||
    !["group", "p2p"].some((t) => t === m.chat_type) ||
    typeof m.create_time !== "string"
  )
    return;
  const content = parse(m.content).text;
  if (typeof content !== "string") return;
  let text = content;
  let mention = false;
  if (Array.isArray(m.mentions))
    for (const at of m.mentions.slice(0, 100)) {
      if (
        record(at) &&
        record(at.id) &&
        at.id.open_id === bot &&
        token(at.key)
      ) {
        mention = true;
        text = text.replace(at.key, "");
      }
    }
  return {
    id: m.message_id,
    user: sender.sender_id.open_id,
    chat: m.chat_id,
    group: m.chat_type === "group",
    text,
    time: Number(m.create_time),
    mention,
  };
}
export function access(c: ChannelConfig, m: Incoming, since: number) {
  if (
    !c.enabled ||
    !m.text.trim() ||
    m.text.length > 8000 ||
    !Number.isSafeInteger(m.time) ||
    m.time < since ||
    m.time > Date.now() + 60000 ||
    !channelId(c.kind, false, m.user) ||
    m.id.length > 256
  )
    return "skip";
  if (m.group) {
    if (!channelId(c.kind, true, m.chat)) return "skip";
    if (c.restricted && !c.groups.includes(m.chat)) return "group";
    if (!m.mention && !c.noMention.includes(m.chat)) return "skip";
  } else {
    if (c.kind === "telegram" && m.chat !== m.user) return "skip";
    if (c.restricted && !c.users.includes(m.user)) return "user";
  }
  return "allow";
}
