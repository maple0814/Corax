import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  emptyChannel,
  isChannelCommand,
  remoteRef,
  type ChannelConfig,
  type ChannelKind,
} from "@corax/protocol";
import { Fragments, gatewayAllowed } from "../src/channels/transport.js";
import {
  access,
  dingMessage,
  telegramMessage,
  larkMessage,
} from "../src/channels/messages.js";
import { BotApi } from "../src/channels/api.js";
const type = "channel.manage" as const;
const model = remoteRef(randomUUID(), "chat");
const secret = randomUUID();
const tg = `123456:${randomUUID()}`;
const config = (kind: ChannelKind): ChannelConfig => ({
  ...emptyChannel(kind),
  appId:
    kind === "telegram"
      ? ""
      : kind === "dingtalk"
        ? "ding_example"
        : "cli_example",
});
test("platform decoding, host isolation, bounded fragment assembly and mention rules", async () => {
  assert(!gatewayAllowed("feishu", new URL("wss://example.org/")));
  assert(!gatewayAllowed("lark", new URL("wss://gateway.feishu.cn/")));
  assert(
    !isChannelCommand({
      type,
      action: "save",
      expected: "",
      secret,
      config: { ...config("feishu"), users: ["oc_bad"] },
    }),
  );
  assert(
    !isChannelCommand({
      type,
      action: "save",
      expected: "",
      secret,
      config: { ...config("lark"), enabled: true, model: "codex" },
    }),
  );
  const fragments = new Fragments();
  const headers = new Map([
    ["message_id", "1"],
    ["sum", "2"],
    ["seq", "1"],
  ]);
  assert.equal(fragments.merge(headers, Buffer.from("B")), undefined);
  headers.set("seq", "0");
  assert.equal(fragments.merge(headers, Buffer.from("A"))?.toString(), "AB");
  const lark = larkMessage(
    {
      header: { app_id: "cli_example", event_type: "im.message.receive_v1" },
      event: {
        sender: { sender_type: "user", sender_id: { open_id: "ou_user" } },
        message: {
          message_type: "text",
          chat_id: "oc_group",
          chat_type: "group",
          message_id: "om_test",
          create_time: String(Date.now()),
          content: JSON.stringify({ text: "@bot hi" }),
          mentions: [{ id: { open_id: "ou_bot" }, key: "@bot" }],
        },
      },
    },
    "ou_bot",
    "cli_example",
  );
  assert(lark);
  const cfg = { ...config("lark"), enabled: true, model, groups: ["oc_group"] };
  assert.equal(access(cfg, lark, 0), "allow");
  assert.equal(access(cfg, { ...lark, mention: false }, 0), "skip");
  assert.equal(
    access({ ...cfg, noMention: ["oc_group"] }, { ...lark, mention: false }, 0),
    "allow",
  );
  const ding = dingMessage(
    JSON.stringify({
      msgtype: "text",
      msgId: "1",
      senderStaffId: "123",
      conversationId: "cidab==",
      conversationType: "2",
      createAt: Date.now(),
      isInAtList: true,
      text: { content: "hi" },
    }),
    "ding_example",
  );
  assert(ding?.group);
  assert(
    !telegramMessage(
      { message: { from: { is_bot: true }, text: "loop" } },
      "TestBot",
    ),
  );
  const api = new BotApi(
    config("telegram"),
    tg,
    new AbortController().signal,
    async (_host, _path, _signal, body) => {
      assert.deepEqual(body, { limit: 25, timeout: 0, offset: undefined });
      return {
        ok: true,
        result: [
          { message: { from: { id: 12, is_bot: false } } },
          { message: { from: { id: 12, is_bot: false } } },
        ],
      };
    },
  );
  assert.deepEqual(await api.detect(), ["12"]);
});
