import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isDeskResult, isDeskRequest, type DeskRequest } from "@corax/protocol";
import { setup } from "./fixtures/continuity.js";
import { createDevInstance, updateAsset } from "../src/isolation/manifest.js";
import { createRunnerAssetRegistry } from "../src/server/runner-assets.js";
import { Schedules } from "../src/workbench/schedules.js";
import { Repository } from "../src/workbench/repository.js";
import { discover } from "../src/workbench/discovery.js";
import { DatabaseSync } from "node:sqlite";
import { counters } from "../src/persistence/usage-counters.js";
test("terminal: single-use approval, separate streams, invalid links, shutdown reaps running process", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let rejectRemoval = true;
  const assets = createRunnerAssetRegistry(
    createDevInstance({
      projectRoot: f.workspace,
      workspace: f.workspace,
      coraxVersion: "0.9.0",
    }),
    "0.9.0",
    (instance, id, fields) => {
      if (
        rejectRemoval &&
        id.endsWith(":terminal-0") &&
        fields.status === "removed"
      ) {
        rejectRemoval = false;
        throw Error("temporary_manifest_failure");
      }
      return updateAsset(instance, id, fields);
    },
  );
  const r = f.launch(assets);
  t.after(() => r.close());
  const request = (request: DeskRequest) =>
    r.send({ type: "desk.action", request });
  t.after(() => r.stopTools());
  const list = async () => {
    const result = (await request({ kind: "terminals" })).desk;
    assert(result?.kind === "terminals");
    return result.tabs;
  };
  assert(
    !isDeskRequest({
      kind: "browseLocal",
      url: "http://localhost.invalid:4000/",
    }),
  );
  assert(
    !isDeskRequest({ kind: "prepareShell", command: "first\nsecond", tab: "" }),
  );
  assert.equal(
    (
      await r.send({
        type: "desk.action",
        request: {
          kind: "openLocal",
          path: "../private",
          editor: "code",
          line: 1,
        },
      })
    ).error?.code,
    "desk_scope",
  );
  const prepare = async (command: string) => {
    const data = (await request({ kind: "prepareShell", tab: "", command }))
      .desk;
    assert(data?.kind === "prepareShell");
    return data;
  };
  const approval = await prepare("echo LOCAL_FIRST");
  assert.deepEqual(await list(), []);
  const start = { kind: "runShell", ticket: approval.ticket } as const;
  assert((await request(start)).ok);
  assert.equal((await request(start)).error?.code, "desk_conflict");
  const running = await prepare(
    process.platform === "win32" ? "ping -n 25 127.0.0.1" : "sleep 25",
  );
  assert((await request({ kind: "runShell", ticket: running.ticket })).ok);
  for (let i = 0; i < 80 && (await list())[0].state === "running"; i++)
    await delay(30);
  const tabs = await list();
  const metadata = (await request({ kind: "terminals", metadataOnly: true }))
    .desk;
  assert(metadata?.kind === "terminals");
  assert(metadata.tabs.every((tab) => tab.output === ""));
  assert.equal(metadata.tabs[1].generation, running.ticket);
  assert.equal(
    (
      await request({
        kind: "tab",
        tab: running.tab,
        action: "stop",
        generation: approval.ticket,
      })
    ).error?.code,
    "desk_conflict",
  );
  assert.equal((await list())[1].state, "running");
  assert.equal(tabs[0].exit, 0);
  assert.equal(tabs[0].state, "unknown");
  assert(!rejectRemoval);
  assert(
    (await request({ kind: "tab", tab: approval.tab, action: "stop" })).ok,
  );
  assert.equal((await list())[0].state, "ended");
  assert(tabs[0].output.includes("LOCAL_FIRST"));
  assert(!tabs[1].output.includes("LOCAL_FIRST"));
  assert(
    (await request({ kind: "tab", tab: approval.tab, action: "clear" })).ok,
  );
  assert.equal((await list())[0].output, "");
  await r.stopTools();
  assert.deepEqual(await list(), []);
  assert(assets.cleanup().removed);
});
test("products and project memory: confirmed message only, stale revision, restore, provenance and restart", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const request = (request: DeskRequest) =>
    r.send({ type: "desk.action", request });
  const { sessionId: group, threadId: thread } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(group && thread);
  const { turnId } = await r.send({
    type: "turn.send",
    historySource: "corax",
    sessionId: group,
    messageId: "msg",
    text: "Question",
  });
  assert(turnId);
  const blocked = await request({
    kind: "prepareShell",
    command: "echo must_not_run",
    tab: "",
  });
  assert.equal(blocked.error?.code, "desk_busy");
  const threadId = r.store.bindings.latest(group)!.nativeId;
  r.notify("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "reply",
    delta: "Verified source",
  });
  r.finish(threadId, turnId);
  const m = r.store.transcriptPage(f.workspace, group, thread).messages[1];
  const anchor = { group, thread, message: m.id, seq: m.firstSeq };
  const create = {
    kind: "createProduct",
    title: "Result",
    format: "report",
    anchor,
    revision: 0,
  } as const;
  assert(
    !(await request({ ...create, anchor: { ...anchor, thread: "invalid" } }))
      .ok,
  );
  const created = (await request(create)).desk;
  assert(created?.kind === "createProduct");
  const id = created.id;
  mkdirSync(join(f.workspace, "nested"));
  writeFileSync(join(f.workspace, "nested", "Verified.ts"), "unrelated");
  writeFileSync(join(f.workspace, "nested", "Verified.env"), "hidden");
  const hits = (await request({ kind: "findTools", query: "verified" })).desk;
  assert(hits?.kind === "findTools" && isDeskResult(hits));
  assert.deepEqual(hits.files, ["nested/Verified.ts"]);
  assert.deepEqual(hits.products, [{ id, title: "Result" }]);
  assert(!JSON.stringify(hits).includes("Verified source"));
  const edit = {
    kind: "reviseProduct",
    id,
    text: "revision",
    note: "new section",
    revision: 1,
  } as const;
  assert((await request(edit)).ok);
  assert(!(await request(edit)).ok);
  assert((await request({ ...edit, revision: 2, text: "Verified source" })).ok);
  const proposal = {
    type: "memory.propose",
    native: true,
    sessionId: group,
    scope: "project",
    key: "guide",
    value: "Use local history",
    days: 30,
    anchor,
  } as const;
  assert(
    !(await r.send({ ...proposal, anchor: { ...anchor, seq: 123456 } })).ok,
  );
  const saved = await r.send(proposal);
  assert(saved.memories, JSON.stringify(saved.error));
  assert.equal(saved.memories[0].state, "candidate");
  assert(saved.memories[0].provenance.includes(group));
  r.close();
  r = f.launch();
  const result = (await request({ kind: "library" })).desk;
  assert(result?.kind === "library" && isDeskResult(result));
  assert.deepEqual(
    result.items[0].versions.map((e) => e.text),
    ["Verified source", "revision", "Verified source"],
  );
  assert.equal(result.revision, 3);
  assert((await request({ kind: "removeProduct", id, revision: 3 })).ok);
});
test("schedule: idle checks, no unattended shell dispatch, pause, restart and cancellation", (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  let now = 100;
  const launch = () =>
    new Schedules(
      f.workspace,
      r.store.desk,
      new Repository(f.workspace),
      () => now,
    );
  let s = launch();
  t.after(() => s.stop());
  const read = () => {
    const p = s.request({ kind: "schedules" });
    assert(p.kind === "schedules");
    return p;
  };
  s.request({ kind: "schedule", task: "test", minutes: 1, revision: 0 });
  now += 300000;
  s.tick();
  const row = read().items[0];
  assert.deepEqual(
    row.history.map((h) => h.state),
    ["waiting"],
  );
  const change = {
    kind: "changeSchedule",
    id: row.id,
    action: "pause",
    revision: 2,
  } as const;
  s.request({ ...change, action: "ack" });
  assert.equal(read().items[0].history[0].state, "acknowledged");
  assert.equal(read().items[0].next, row.next);
  assert.throws(
    () => s.request({ ...change, action: "ack", revision: 3 }),
    /conflict/,
  );
  s.request({ ...change, revision: 3 });
  now += 900000;
  s.stop();
  s = launch();
  s.tick();
  assert.equal(read().items[0].history.length, 1);
  assert.throws(() => s.request(change), /conflict/);
  s.request({ ...change, action: "remove", revision: 4 });
  assert.equal(read().items.length, 0);
  for (let i = 0; i < 2; i++)
    s.request({
      kind: "schedule",
      task: "changes",
      minutes: 1,
      revision: read().revision,
    });
  now += 60001;
  s.tick();
  assert.deepEqual(
    read().items.map((i) => i.history[0].state),
    ["error", "error"],
  );
  s.stop();
  assert.throws(read, /unavailable/);
});
test("extension inventory never includes configuration values or follows linked settings", (t) => {
  const f = setup();
  t.after(f.cleanup);
  const dir = join(f.workspace, ".codex");
  mkdirSync(join(dir, "skills", "demo"), { recursive: true });
  writeFileSync(join(dir, "skills", "demo", "SKILL.md"), "not exported");
  writeFileSync(
    join(dir, "config.toml"),
    '[mcp_servers.computer_use]\ncommand="not exported"\n[mcp_servers.computer_use.env]\nKEY="not exported"\n[mcp_servers."alpha.beta"]\n[mcp_servers."alpha.beta".env]',
  );
  writeFileSync(
    join(f.workspace, ".claude.json"),
    JSON.stringify({
      hooks: { Stop: [{ command: "not exported" }] },
      mcpServers: { local: { args: ["not exported"] } },
    }),
  );
  if (process.platform !== "win32")
    symlinkSync(join(f.workspace, ".claude.json"), join(dir, "hooks.json"));
  const data = discover(f.workspace);
  assert(isDeskResult(data));
  assert.equal(data.items.length, 5);
  assert.deepEqual(
    data.items.filter((x) => x.type === "mcp").map((x) => x.name),
    ["alpha.beta", "local"],
  );
  assert(!JSON.stringify(data).includes("not exported"));
  writeFileSync(join(f.workspace, ".claude.json"), "malformed");
  const skillOnly = discover(f.workspace, ["skill"]);
  assert.equal(skillOnly.partial, false);
  assert.deepEqual(
    skillOnly.items.map((item) => item.name),
    ["demo"],
  );
  assert.deepEqual(
    discover(f.workspace, ["computer"]).items.map((item) => item.name),
    ["computer_use"],
  );
  assert.deepEqual(
    discover(f.workspace, ["mcp"]).items.map((item) => item.name),
    ["alpha.beta"],
  );
  const malformed = discover(f.workspace);
  assert(malformed.partial && malformed.items.length === 3);
  assert(malformed.issues?.includes("~/.claude.json"));
  const project = join(f.workspace, "example");
  mkdirSync(join(project, ".claude"), { recursive: true });
  mkdirSync(join(project, ".codex"));
  writeFileSync(
    join(project, ".codex", "config.toml"),
    '[mcp_servers."alpha.beta"]',
  );
  writeFileSync(
    join(project, ".mcp.json"),
    JSON.stringify({ mcpServers: { files: { command: "not exported" } } }),
  );
  writeFileSync(join(project, ".claude", "settings.local.json"), "invalid");
  const inventory = discover(f.workspace, ["mcp"], project);
  assert(isDeskResult(inventory));
  const matches = inventory.items.filter((item) => item.name === "alpha.beta");
  assert.deepEqual(
    matches.map((x) => x.scope),
    ["workspace", "device"],
  );
  assert.notEqual(matches[0].key, matches[1].key);
  assert.equal(
    inventory.items.find((x) => x.name === "files")?.owner,
    "Claude Code",
  );
  assert(inventory.issues?.includes("./.claude/settings.local.json"));
  assert(!JSON.stringify(inventory).includes("not exported"));
});
test("usage: per-thread deltas, API replay deduplication and unknowns", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(
    "CREATE TABLE conversation(conversation_id,workspace_id);INSERT INTO conversation VALUES('s','w');CREATE TABLE event(seq INTEGER PRIMARY KEY,session_id,turn_id,type,payload_json,occurred_at)",
  );
  const record = (turn: string, type: string, p: object) =>
    db
      .prepare("INSERT INTO event VALUES(NULL,'s',?,?,?,?)")
      .run(turn, type, JSON.stringify(p), new Date().toISOString());
  for (const [turn, total] of [
    ["a", 20],
    ["b", 32],
  ] as const) {
    record(turn, "turn.started", { source: "native", model: "test" });
    for (let i = 0; i < 2; i++)
      record(turn, "agent.observed", {
        version: 1,
        kind: "usage",
        nativeThread: "thread",
        nativeTurn: turn,
        usage: { input: 5, total, window: null },
      });
  }
  record("c", "turn.started", { source: "api", model: "test" });
  for (let i = 0; i < 2; i++)
    record("c", "agent.observed", {
      version: 1,
      kind: "api",
      responses: [
        { model: "test", usage: { input: 1, output: 2, total: 3 } },
        { model: null, usage: null },
      ],
    });
  record("d", "turn.started", {
    source: "api",
    runtime: "claude",
    model: "external",
  });
  record("b", "agent.observed", {
    version: 1,
    kind: "usage",
    nativeThread: "thread",
    nativeTurn: "b",
    usage: { input: 5, total: 20, window: null },
  });
  record("b", "agent.observed", {
    version: 1,
    kind: "usage",
    nativeThread: "thread",
    nativeTurn: "b",
    usage: { input: 5, total: 32, window: null },
  });
  const result = counters(db, "w", 0);
  assert(isDeskResult(result));
  assert.equal(result.items.length, 5);
  assert.equal(
    result.items.find((x) => x.agent === "Claude Code")?.total,
    null,
  );
  assert.equal(
    result.items.reduce((s, x) => s + (x.total ?? 0), 0),
    35,
  );
  assert(result.partial);
  assert.equal(counters(db, "other", 0).items.length, 0);
});

test("usage baselines are per carrier across a 4096-event cut, never charge worker usage to the main model", (t) => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(
    "CREATE TABLE conversation(conversation_id,workspace_id);INSERT INTO conversation VALUES('s','w');CREATE TABLE event(seq INTEGER PRIMARY KEY,session_id,turn_id,type,payload_json,occurred_at)",
  );
  const put = db.prepare("INSERT INTO event VALUES(NULL,'s',?,?,?,?)");
  const record = (turn: string, type: string, p: object) =>
    put.run(turn, type, JSON.stringify(p), new Date().toISOString());
  const usage = (nativeThread: string, nativeTurn: string, total: number) => ({
    version: 1,
    kind: "usage",
    nativeThread,
    nativeTurn,
    usage: { total, input: 1, window: null },
  });
  record("old", "agent.observed", usage("old", "old", 100));
  for (let n = 0; n < 4096; n++)
    record("filler", "turn.started", {
      source: "native",
      nativeMode: "compact",
    });
  for (const [key, thread, total] of [
    ["new", "fresh", 17],
    ["continued", "old", 111],
  ] as const) {
    record(key, "turn.started", { source: "native", model: key });
    record(key, "agent.observed", usage(thread, key, total));
  }
  record("new", "agent.observed", {
    ...usage("worker", "w", 9),
    origin: {
      runId: "run",
      stepId: "step",
      attempt: 1,
      thread: "worker",
      turn: "w",
    },
  });
  const r = counters(db, "w", 0);
  assert(r.partial);
  assert.equal(r.items.find((i) => i.model === "new")?.total, 17);
  assert.equal(r.items.find((i) => i.model === "continued")?.total, 11);
  const worker = r.items.find((i) => i.agent === "Worker");
  assert(worker && worker.total === 9 && !worker.model && !worker.provider);
});
test("a transient schedule read failure does not cancel future checks and the limit is enforced", (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(r.close);
  t.mock.timers.enable({ apis: ["setInterval"] });
  let now = 1;
  const s = new Schedules(
    f.workspace,
    r.store.desk,
    new Repository(f.workspace),
    () => now,
  );
  t.after(() => s.stop());
  for (let i = 0; i < 24; i++)
    s.request({ kind: "schedule", task: "test", minutes: 1, revision: i });
  assert.throws(
    () =>
      s.request({ kind: "schedule", task: "test", minutes: 1, revision: 24 }),
    /desk_limit/,
  );
  now += 60001;
  t.mock.method(
    r.store.desk,
    "get",
    () => {
      throw Error("transient");
    },
    { times: 1 },
  );
  t.mock.timers.tick(15000);
  t.mock.timers.tick(15000);
  const page = s.request({ kind: "schedules" });
  assert(page.kind === "schedules");
  assert.equal(page.items.length, 24);
  assert(
    page.items.every(
      (x) => x.history.length === 1 && x.history[0].state === "waiting",
    ),
  );
});

test("independent discovery requests accept only bounded unique categories", () => {
  assert(isDeskRequest({ kind: "discover" }));
  assert(isDeskRequest({ kind: "discover", types: ["skill", "hook"] }));
  for (const types of [[], ["hook", "hook"], ["unknown"], null, "mcp", [1]])
    assert(!isDeskRequest({ kind: "discover", types }));
});
