import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import {
  isProviderCommand,
  isProviderSettings,
  remoteRef,
  type ProviderCommand,
} from "@corax/protocol";
import { LegacyApiProviders } from "./fixtures/legacy-api.js";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
const type = "provider.manage" as const;
const choose = (main: string) => ({ type, action: "main" as const, main });
const save = () => ({
  type,
  action: "save" as const,
  name: "test",
  baseUrl: "https://example.invalid/v1",
  key: randomUUID(),
});
function fixture() {
  const keys = new Map<string, string>();
  const requests: string[] = [];
  const state = { model: "test", lock: false, keys, requests };
  const create = (path: string) =>
    new LegacyApiProviders(
      path,
      (key) => ({
        getPassword: () => (state.lock ? null : (keys.get(key) ?? null)),
        setPassword: (value) => {
          keys.set(key, value);
        },
        deletePassword: () => keys.delete(key),
      }),
      async (url, init) => {
        if (String(url).endsWith("/models"))
          return Response.json({ data: [{ id: state.model }] });
        requests.push(JSON.parse(String(init?.body)).messages[0].content);
        return Response.json({
          choices: [{ finish_reason: "stop", message: { content: "ok" } }],
        });
      },
    );
  return { create, state };
}
test("default recipient decodes old settings but never accepts an executor, key or ambient model as a main", () => {
  const settings = { plan: "", exec: "", providers: [], pending: false };
  assert(isProviderSettings(settings));
  for (const main of ["codex", remoteRef(randomUUID(), "agent")]) {
    assert(isProviderCommand(choose(main)));
    assert(isProviderSettings({ ...settings, main }));
    assert(!isProviderCommand({ ...choose(main), plan: "" }));
    assert(!isProviderSettings({ ...settings, main, key: "leak" }));
  }
  for (const main of [
    "",
    null,
    undefined,
    "abc",
    "api:deepseek",
    "remote:bad",
    "codex ",
    remoteRef(randomUUID(), "x".repeat(129)),
  ]) {
    assert(!isProviderCommand({ ...choose("codex"), main }));
    assert(!isProviderSettings({ ...settings, main }));
  }
});
test("project defaults survive restart independently of roles; missing credentials, stale catalogs, rotation and corrupt storage fail closed", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-main-"));
  const path = join(root, "history.sqlite");
  const { create, state } = fixture();
  let a = create(path);
  const b = create(join(root, "b", "history.sqlite"));
  t.after(() => {
    a.close();
    b.close();
    rmSync(root, { recursive: true, force: true });
  });
  const manage = (cmd: ProviderCommand) => a.command(cmd, () => true);
  assert((await manage(save())).ok);
  const id = a.settings().providers[0]!.id;
  const main = remoteRef(id, "test");
  assert.equal(a.settings().main, undefined);
  assert(!(await b.command(choose(main), () => true)).ok);
  state.lock = true;
  const bad = await manage(choose(main));
  assert("error" in bad && bad.error.code === "provider_vault");
  state.lock = false;
  assert((await manage(choose(main))).ok);
  assert((await manage({ type, action: "roles", plan: "", exec: "" })).ok);
  a.close();
  a = create(path);
  assert.equal(a.settings().main, main);
  assert.equal(b.settings().main, undefined);
  for (const cmd of [
    { type, action: "remove" as const, id },
    { ...save(), id },
  ]) {
    const result = await manage(cmd);
    assert("error" in result && result.error.code === "provider_bound");
  }
  state.model = "replacement";
  assert((await manage({ type, action: "refresh", id })).ok);
  const stale = await manage(choose(main));
  assert("error" in stale && stale.error.code === "model_not_available");
  assert.equal(a.settings().main, main);
  assert.equal(a.resolve(main), undefined);
  assert((await manage(choose("codex"))).ok);
  assert((await manage({ type, action: "remove", id })).ok);
  assert.equal(state.keys.size, 0);
  assert.deepEqual(state.requests, []);
  a.close();
  const db = new DatabaseSync(join(root, "providers", "settings.sqlite"));
  try {
    db.exec("UPDATE main_agent SET target='api:deepseek'");
  } finally {
    db.close();
  }
  a = create(path);
  const broken = await manage({ type, action: "list" });
  assert("error" in broken && broken.error.code === "provider_storage");
});
test("the bridge saves a suggestion without sending; the first explicit remote turn is isolated and changing the default cannot authorize a handoff", async (t) => {
  const { create, state } = fixture();
  const f = await openFixture(() => {}, create);
  t.after(f.close);
  writeFileSync(join(f.workspace, "AGENTS.md"), "PRIVATE_FIXTURE");
  const saved = await sendCommand(f, "save", save());
  assert("providers" in saved && isProviderSettings(saved.providers));
  const target = remoteRef(saved.providers.providers[0]!.id, "test");
  const configured = await sendCommand(f, "set", choose(target));
  assert("providers" in configured && isProviderSettings(configured.providers));
  assert.equal(configured.providers.main, target);
  assert.equal(f.codex.threadStarts, 0);
  assert.equal(state.requests.length, 0);
  const { sessionId } = await sendCommand(f, "start", {
    type: "session.create",
  });
  assert(sessionId);
  const done = waitForMessage(
    f.socket,
    (m) => (m.event as { type?: string })?.type === "turn.completed",
  );
  assert(
    (
      await sendCommand(f, "send", {
        type: "turn.send",
        messageId: randomUUID(),
        sessionId,
        main: target,
        text: "first public",
      })
    ).ok,
  );
  await done;
  assert.equal(state.requests.length, 1);
  assert.match(state.requests[0]!, /first public/);
  assert.doesNotMatch(state.requests[0]!, /PRIVATE_FIXTURE/);
  assert((await sendCommand(f, "change", choose("codex"))).ok);
  assert.equal(
    (
      await sendCommand(f, "no-consent", {
        type: "turn.send",
        sessionId,
        main: "codex",
        text: "continue",
      })
    ).error?.code,
    "handoff_required",
  );
  assert.equal(f.codex.turnStarts, 0);
  assert.equal(state.requests.length, 1);
});
