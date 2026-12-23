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
function fixture(t: import("node:test").TestContext) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-ext-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return join(root, "history.sqlite");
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
  const j = new Journal(fixture(t));
  j.change("active");
  const m = new McpRegistry(j, 300);
  t.after(async () => {
    await m.shutdown();
    j.close();
  });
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
  const path = fixture(t);
  for (let i = 0; i < 3; i++) {
    const j = new Journal(path);
    assert.equal(j.reconcile(), "absent");
    j.intent("skill");
    j.intent("stdio", "s");
    j.close();
  }
  const j = new Journal(path);
  t.after(() => j.close());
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
  const ext = new Extensions(fixture(t));
  t.after(async () => {
    await ext.drain();
    ext.close();
  });
  const manage = (
    action: import("@corax/protocol").ExtensionAction,
    ticket?: string,
  ) => ext.manage({ type: "extension.manage", action, ticket });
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
