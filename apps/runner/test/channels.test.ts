import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate as tick } from "node:timers/promises";
import {
  channelKinds,
  emptyChannel,
  isCoraxCommandResultEnvelope,
  matchesResultTarget,
  remoteRef,
  type ChannelConfig,
  type ChannelKind,
} from "@corax/protocol";
import { ProviderStore } from "../src/providers/store.js";
import type { Vault } from "../src/providers/credentials.js";
import { Channels } from "../src/channels/service.js";
import type { Subscribe } from "../src/channels/transport.js";
import type { Call, Incoming } from "../src/channels/api.js";
import { Registration } from "../src/channels/registration.js";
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
const platform: Call = async (_host, path) => {
  if (path.endsWith("/getMe"))
    return {
      ok: true,
      result: { username: "TestBot", is_bot: true, id: 123456 },
    };
  if (path.endsWith("/info")) return { code: 0, bot: { open_id: "ou_bot" } };
  if (path.endsWith("/accessToken")) return { accessToken: randomUUID() };
  if (path.endsWith("/internal"))
    return { code: 0, tenant_access_token: randomUUID() };
  throw new Error("unexpected request");
};
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "corax-channel-"));
  const path = join(root, "providers", "settings.sqlite");
  const secrets = new Map<string, string>();
  let locked = false;
  const vault: Vault = (id) => ({
    getPassword: () => secrets.get(id) ?? null,
    setPassword: (value) => {
      secrets.set(id, value);
    },
    deletePassword: () => !locked && secrets.delete(id),
  });
  const store = new ProviderStore("workspace-A", vault, path);
  const service = new Channels(
    store.channels(),
    { available: () => true, answer: async () => assert.fail() },
    platform,
  );
  t.after(() => {
    service.stop();
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  return {
    service,
    store,
    vault,
    path,
    secrets,
    lock: (value: boolean) => {
      locked = value;
    },
  };
}
test("four platforms verify independently; app settings survive project switch without storing credentials in SQLite or returning them", async (t) => {
  const f = fixture(t);
  for (const kind of channelKinds) {
    const cmd = {
      type,
      config: config(kind),
      secret: kind === "telegram" ? tg : secret,
      expected: "",
    };
    const probe = await f.service.command({ ...cmd, action: "test" });
    assert(probe.ok);
    assert(!probe.channels.entries.some((row) => row.config.kind === kind));
    const saved = await f.service.command({ ...cmd, action: "save" });
    assert(saved.ok);
    const result = {
      kind: "result",
      version: 1,
      requestId: randomUUID(),
      ...saved,
    };
    assert(isCoraxCommandResultEnvelope(result));
    assert(matchesResultTarget({ type, channelAction: "save" }, result));
    assert(!matchesResultTarget({ type, channelAction: "test" }, result));
    assert(!JSON.stringify(result).includes(cmd.secret));
    assert(
      !isCoraxCommandResultEnvelope({
        ...result,
        channels: { ...result.channels, secret: cmd.secret },
      }),
    );
  }
  assert.equal(f.secrets.size, 4);
  const second = new ProviderStore("workspace-B", f.vault, f.path);
  try {
    const rows = second.channels().rows();
    assert.equal(rows.length, 4);
    for (const row of rows)
      assert.equal(
        second.channels().secret(row),
        row.config.kind === "telegram" ? tg : secret,
      );
  } finally {
    second.close();
  }
  const dir = join(f.path, "..");
  for (const name of readdirSync(dir)) {
    const file = readFileSync(join(dir, name));
    assert(!file.includes(tg) && !file.includes(secret));
  }
});
test("failed cleanup leaves a retryable intent, a committed replacement and an uninstall guard; stale edits are refused", async (t) => {
  const f = fixture(t);
  const input = {
    type,
    action: "save" as const,
    config: config("feishu"),
    expected: "",
    secret,
  };
  const first = await f.service.command(input);
  assert(first.ok);
  const expected = first.channels.entries[0].id;
  const mismatch = await f.service.command({
    ...input,
    expected,
    secret: "",
    config: { ...input.config, appId: "cli_other" },
  });
  assert(!mismatch.ok && mismatch.error.code === "channel_invalid");
  f.lock(true);
  const saved = await f.service.command({
    ...input,
    expected,
    secret: randomUUID(),
  });
  assert(saved.ok && saved.channels.pending);
  assert.equal(f.secrets.size, 2);
  const stale = await f.service.command({
    type,
    action: "remove",
    kind: "feishu",
    expected,
  });
  assert(!stale.ok && stale.error.code === "channel_stale");
  const removed = await f.service.command({
    type,
    action: "remove",
    kind: "feishu",
    expected: saved.channels.entries[0].id,
  });
  assert(!removed.ok);
  assert(existsSync(f.path + ".channels"));
  f.lock(false);
  const cleaned = await f.service.command({ type, action: "cleanup" });
  assert(cleaned.ok && !cleaned.channels.pending);
  assert.equal(f.secrets.size, 0);
  assert(!existsSync(f.path + ".channels"));
});
test("pairing rejects the wrong tenant and canceled attempts; device code never reaches the result", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 10000 });
  const id = randomUUID();
  const reg = new Registration(async (_host, _path, _signal, body) => {
    assert(body instanceof URLSearchParams);
    return body.get("action") === "begin"
      ? { device_code: secret, user_code: "ABCD", interval: 2 }
      : {
          user_info: { tenant_brand: "lark" },
          client_id: "cli_foreign",
          client_secret: secret,
        };
  }, new AbortController().signal);
  await reg.begin("feishu", id);
  assert(!JSON.stringify(await reg.poll("feishu", id)).includes(secret));
  t.mock.timers.tick(2100);
  await assert.rejects(reg.poll("feishu", id), /channel_brand/);
  reg.cancel(id);
  await assert.rejects(reg.poll("feishu", id), /channel_expired/);
});
test("allowed Telegram text receives one reply; blocked, replayed and canceled turns never send", async (t) => {
  const f = fixture(t);
  const calls: string[] = [];
  const sends: object[] = [];
  let dispatch: Parameters<Subscribe>[3] | undefined;
  let resolveAnswer: (s: string) => void = () => {};
  const service = new Channels(
    f.store.channels(),
    {
      available: (ref) => ref === model,
      answer: async (_ref, text) => {
        calls.push(text);
        return text === "hold"
          ? new Promise<string>((r) => {
              resolveAnswer = r;
            })
          : "answer";
      },
    },
    async (host, path, signal, body) => {
      if (!path.endsWith("/sendMessage"))
        return platform(host, path, signal, body);
      sends.push(body ?? {});
      return { ok: true, result: { message_id: 4 } };
    },
    async (api, _bot, ready, accept) => {
      dispatch = accept;
      ready();
      await new Promise<void>((resolve) =>
        api.signal.addEventListener("abort", () => resolve(), { once: true }),
      );
    },
  );
  t.after(() => service.stop());
  const saved = await service.command({
    type,
    action: "save",
    config: { ...config("telegram"), model, enabled: true, users: ["25"] },
    expected: "",
    secret: tg,
  });
  assert(saved.ok);
  await tick();
  assert(dispatch);
  const msg: Incoming = {
    id: "1",
    chat: "25",
    user: "25",
    group: false,
    text: "hello",
    mention: false,
    time: Date.now(),
  };
  dispatch({ ...msg, user: "26", chat: "26" });
  dispatch(msg);
  dispatch(msg);
  await tick();
  assert.deepEqual(calls, ["hello"]);
  assert.deepEqual(sends, [{ chat_id: "25", text: "answer" }]);
  const status = await service.command({ type, action: "list" });
  assert(status.ok);
  assert.deepEqual(status.channels.entries[0].blockedUsers, ["26"]);
  dispatch({ ...msg, id: "2", text: "hold" });
  await tick();
  const restart = await service.command({
    type,
    action: "restart",
    kind: "telegram",
    expected: saved.channels.entries[0].id,
  });
  assert(!restart.ok && restart.error.code === "channel_busy");
  await service.command({
    type,
    action: "disable",
    kind: "telegram",
    expected: saved.channels.entries[0].id,
  });
  resolveAnswer("late");
  await tick();
  assert.equal(sends.length, 1);
});
