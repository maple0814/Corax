import {
  isExtensionCommand,
  isExtensionReport,
  type ExtensionAction,
} from "@corax/protocol";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Journal } from "../src/extensions/journal.js";
import { Extensions } from "../src/extensions/service.js";
import { McpRegistry, environment } from "../src/extensions/mcp.js";
import { resolveSkill } from "../src/extensions/skills.js";
import { setTimeout as delay } from "node:timers/promises";
function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-ext-")));
  return {
    path: join(root, "history.sqlite"),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}
test("skill priorities, invalid sources, missing and conflicts are distinct", () => {
  const a = {
    scope: "builtin",
    origin: "a",
    content: { name: "review", body: "body" },
  } as const;
  assert.equal(
    resolveSkill("review", [a, { ...a, scope: "project", origin: "b" }])
      .provenance,
    "b",
  );
  assert.throws(() => resolveSkill("review", [a, a]), /conflict/);
  assert.throws(
    () => resolveSkill("review", [{ ...a, content: null }]),
    /invalid/,
  );
  assert.throws(() => resolveSkill("other", [a]), /missing/);
});
test("MCP isolated stdio, per-session disconnect, pending shutdown and idle cleanup", async (t) => {
  const { path, cleanup } = fixture();
  const j = new Journal(path);
  j.change("active");
  const m = new McpRegistry(j, 300);
  t.after(async () => {
    await m.shutdown();
    j.close();
  });
  t.after(cleanup);
  assert(
    Object.keys(environment()).every((k) => ["SystemRoot", "LANG"].includes(k)),
  );
  await Promise.all([m.read("a"), m.read("b")]);
  assert.equal(m.size, 2);
  await m.disconnect("a");
  assert.equal(m.size, 1);
  await delay(650);
  assert.equal(m.size, 0);
  const pending = assert.rejects(m.read("c"));
  await Promise.all([pending, m.shutdown(), m.shutdown()]);
  assert.equal(m.size, 0);
  assert.equal(j.reconcile(), "active");
});
test("3 interrupted starts, unknown fields preserved, marker mismatch stops removal", (t) => {
  const { path, cleanup } = fixture();
  for (let i = 0; i < 3; i++) {
    const j = new Journal(path);
    assert.equal(j.reconcile(), "absent");
    j.intent("skill");
    j.intent("stdio", "s");
    j.close();
  }
  const j = new Journal(path);
  t.after(() => j.close());
  t.after(cleanup);
  j.reconcile();
  j.db.exec(`INSERT INTO config VALUES('other','keep')`);
  j.change("active");
  const token = j.token();
  j.change("disabled");
  assert.throws(() => j.change("absent", token));
  j.change("absent", j.token());
  j.change("absent", j.token());
  assert(j.verifyRemoved());
  assert.equal(
    j.db.prepare("SELECT body FROM config WHERE name='other'").get()?.body,
    "keep",
  );
  j.change("active");
  j.db.exec(`UPDATE config SET body='external' WHERE name='review'`);
  assert.throws(() => j.reconcile(), /unknown/);
  assert.throws(() => j.change("absent", token));
  assert.equal(
    j.db.prepare("SELECT body FROM config WHERE name='review'").get()?.body,
    "external",
  );
});
test("preview required and never auto-load; actual MCP resource reaches selected turn only", async (t) => {
  const { path, cleanup } = fixture();
  const ext = new Extensions(path);
  t.after(async () => {
    await ext.drain();
    ext.close();
  });
  t.after(cleanup);
  const manage = (action: ExtensionAction, ticket?: string) =>
    ext.manage({ type: "extension.manage", action, ticket });
  assert.equal((await manage("enable")).state, "active");
  assert.equal(await ext.context("a", "hello"), undefined);
  assert.match(
    (await ext.context("a", "/skill review test"))!.text,
    /checklist/,
  );
  assert.equal((await manage("reload")).clients, 0);
  assert.equal((await manage("disable")).state, "disabled");
  await assert.rejects(ext.context("a", "/skill review test"));
  assert.equal((await manage("uninstall", "x")).state, "blocked");
  assert.equal(
    (await manage("uninstall", (await manage("plan")).ticket)).result,
    "removed",
  );
});

test("independent controls retain the other selection and drain temporary MCP checks", async (t) => {
  const { path, cleanup } = fixture();
  let ext = new Extensions(path);
  t.after(async () => {
    await ext.drain();
    ext.close();
    cleanup();
  });
  const manage = async (action: ExtensionAction, ticket?: string) => {
    const command = {
      type: "extension.manage",
      action,
      ...(ticket ? { ticket } : {}),
    } as const;
    assert(isExtensionCommand(command));
    const result = await ext.manage(command);
    assert(isExtensionReport(result));
    return result;
  };
  const neither = { skill: false, mcp: false };
  const skill = { skill: true, mcp: false };
  const mcp = { skill: false, mcp: true };
  const both = { skill: true, mcp: true };
  assert.deepEqual((await manage("status")).controls, neither);
  assert.equal((await manage("check-mcp")).result, "failed");
  assert.deepEqual((await manage("enable-mcp")).controls, mcp);
  const checking = manage("check-mcp");
  const later = manage("status");
  assert.equal((await manage("enable-skill")).result, "failed");
  assert.equal((await checking).result, "checked");
  assert.deepEqual(await later, {
    state: "active",
    controls: mcp,
    result: "ready",
    clients: 0,
  });
  await assert.rejects(ext.context("a", "/skill review test"));
  assert.deepEqual((await manage("enable-skill")).controls, both);
  assert.match(
    (await ext.context("a", "/skill review test"))!.text,
    /checklist/,
  );
  await assert.rejects(
    ext.context("b", "/skill review test", "off"),
    /skill_missing/,
  );
  assert((await ext.context("b", "/skill review test", "builtin"))?.provenance);
  assert.equal(ext.resource("b"), undefined);
  const original = ext.resource("a");
  assert.equal(original?.state, "idle");
  assert(original.expiresAt! >= original.startedAt);
  await assert.rejects(
    ext.control("b", original.generation, true),
    /binding_changed/,
  );
  await ext.control("a", original.generation, true);
  const restarted = ext.resource("a");
  assert(restarted && restarted.generation !== original.generation);
  await assert.rejects(
    ext.control("a", original.generation, false),
    /binding_changed/,
  );
  await ext.control("a", restarted.generation, false);
  assert.equal(ext.resource("a"), undefined);
  await ext.context("a", "/skill review test");
  assert.equal((await manage("disable-skill")).clients, 1);
  assert.equal((await manage("check-mcp")).clients, 1);
  await assert.rejects(ext.context("a", "/skill review test"));
  await manage("enable-skill");
  const { ticket } = await manage("plan");
  assert.deepEqual(await manage("disable-mcp"), {
    state: "active",
    controls: skill,
    result: "ready",
    clients: 0,
  });
  const stale = await manage("uninstall", ticket);
  assert.equal(stale.result, "failed");
  assert.deepEqual(stale.health?.issues, ["blocked"]);
  assert.deepEqual((await manage("reload")).controls, skill);
  await ext.drain();
  ext.close();
  ext = new Extensions(path);
  assert.deepEqual((await manage("status")).controls, skill);
  assert.equal(
    (await ext.context("a", "/skill review test"))?.provenance,
    "review:builtin",
  );
  assert.equal((await manage("status")).clients, 0);
  assert.deepEqual((await manage("disable-skill")).controls, neither);
  await assert.rejects(ext.context("a", "/skill review test"));
  assert.equal(
    (await manage("uninstall", (await manage("plan")).ticket)).result,
    "removed",
  );
});

test("a failed MCP check survives status reads until an explicit successful retry", async (t) => {
  const { path, cleanup } = fixture();
  const ext = new Extensions(path);
  t.after(async () => {
    await ext.drain();
    ext.close();
    cleanup();
  });
  const manage = (action: ExtensionAction) =>
    ext.manage({ type: "extension.manage", action });
  await manage("enable-mcp");
  const read = t.mock.method(McpRegistry.prototype, "read", async () => {
    throw Error("fixture");
  });
  const failed = await manage("check-mcp");
  assert(isExtensionReport(failed));
  assert.equal(failed.result, "failed");
  assert.deepEqual(failed.health?.issues, ["mcp_check_failed"]);
  assert.deepEqual((await manage("status")).health, failed.health);
  read.mock.restore();
  assert.equal((await manage("check-mcp")).result, "checked");
  assert.equal((await manage("status")).health, undefined);
});

test("legacy controls decode as a pair, unexpected registration fields block activation", async (t) => {
  const { path, cleanup } = fixture();
  const db = new Journal(path);
  t.after(() => {
    db.close();
    cleanup();
  });
  db.change("active");
  const body = db.db
    .prepare("SELECT body FROM config WHERE name='review'")
    .get()!.body;
  assert.equal(typeof body, "string");
  assert.deepEqual(Object.keys(JSON.parse(String(body))), [
    "marker",
    "policy",
    "enabled",
  ]);
  assert.deepEqual(db.snapshot().controls, { skill: true, mcp: true });
  db.change("disabled");
  assert.deepEqual(db.snapshot().controls, { skill: false, mcp: false });
  db.db
    .prepare("UPDATE config SET body=? WHERE name='review'")
    .run(String(body).slice(0, -1) + ',"only":"unknown"}');
  assert.throws(() => db.snapshot(), /unknown/);
  assert.throws(() => db.change("active"), /unknown/);
});

test("extension wire accepts old status but rejects mismatched states, extra fields and malformed actions", () => {
  const report = { state: "active", result: "ready", clients: 0 };
  assert(isExtensionReport(report));
  assert(
    !isExtensionReport({ ...report, controls: { skill: false, mcp: false } }),
  );
  assert(
    !isExtensionReport({
      ...report,
      controls: { skill: true, mcp: false },
      clients: 1,
    }),
  );
  assert(
    !isExtensionReport({
      ...report,
      controls: { skill: true, mcp: false },
      result: "checked",
    }),
  );
  assert(!isExtensionReport({ ...report, controls: { skill: true, mcp: 1 } }));
  assert(
    !isExtensionReport({
      ...report,
      controls: { skill: true, mcp: false, x: 1 },
    }),
  );
  assert(
    !isExtensionCommand({ type: "extension.manage", action: "enable-hook" }),
  );
  assert(
    !isExtensionCommand({
      type: "extension.manage",
      action: "check-mcp",
      server: "external",
    }),
  );
});
