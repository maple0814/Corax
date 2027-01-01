import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import {
  isProviderCommand,
  isProviderSettings,
  isRemoteRef,
  providerTargets,
  remoteRef,
  remoteAgent,
  remoteModel,
  record,
  type ProviderCommand,
} from "@corax/protocol";
import {
  FakeCodex,
  startPortFixture,
  sendCommand,
} from "./fixtures/runner-server.js";
import { Providers } from "../src/providers/service.js";
import { CliInventory } from "../src/providers/cli-inventory.js";
import { stationSources } from "../src/providers/station-sources.js";
import type { Vault } from "../src/providers/credentials.js";

const type = "provider.manage" as const;
function fixture(t: import("node:test").TestContext) {
  const root = mkdtempSync(join(tmpdir(), "corax-models-"));
  const directory = Array.from({ length: 300 }, (_, i) => "m" + i);
  const keys = new Map<string, string>();
  const vault: Vault = (id) => ({
    getPassword: () => keys.get(id) ?? null,
    setPassword: (key) => {
      keys.set(id, key);
    },
    deletePassword: () => keys.delete(id),
  });
  const requests: string[] = [];
  const request: typeof fetch = async (url, options) => {
    if (!options?.body)
      return Response.json({ data: directory.map((id) => ({ id })) });
    const body: unknown = JSON.parse(String(options.body));
    assert.ok(record(body) && typeof body.model === "string");
    const model = body.model;
    requests.push(model);
    if (model === "m43")
      return new Promise((_, reject) =>
        options.signal?.addEventListener(
          "abort",
          () => reject(Error("stopped")),
          { once: true },
        ),
      );
    if (model === "m42") return new Response("", { status: 429 });
    if (String(url).endsWith("/messages"))
      return new Response("", { status: 404 });
    const response = {
      model: model === "m41" ? "wrong" : model,
      status: "completed",
    };
    return new Response(
      [
        { type: "response.created", response },
        { type: "response.completed", response },
      ]
        .map((e) => "data: " + JSON.stringify(e) + "\n\n")
        .join(""),
      { headers: { "content-type": "text/event-stream" } },
    );
  };
  const history = join(root, "history.sqlite");
  const create = () =>
    new Providers(
      history,
      vault,
      request,
      undefined,
      async () => [],
      new CliInventory(() => true),
      () => stationSources(root),
    );
  const service = create();
  t.after(() => {
    service.close();
    rmSync(root, { recursive: true, force: true });
  });
  const send = (cmd: ProviderCommand) => service.command(cmd, () => true);
  const first = () => service.settings().providers[0];
  const check = (model: string) => ({
    type,
    action: "check-model" as const,
    id: first().id,
    revision: first().routing!.revision,
    version: 1 as const,
    model,
    requestId: randomUUID(),
  });
  const add = (name: string) =>
    send({
      type,
      action: "save",
      key: randomUUID(),
      name,
      baseUrl: "https://relay.test/v1",
    });
  return {
    service,
    root,
    directory,
    create,
    requests,
    send,
    first,
    check,
    add,
  };
}
test("Routing v1: exact refs, 300 candidates, 5 then 2, replay and stale revisions", async (t) => {
  const { requests, add, send, check, first, service, directory } = fixture(t);
  assert.ok((await add("A")).ok);
  assert.equal((await add("a")).ok, false);
  assert.equal(first().models.length, 300);
  assert.equal(providerTargets(first()).length, 0);
  assert.deepEqual(requests, [] as string[]);
  const batch = ["m2", "m8", "m13", "m64", "m150"].map(check);
  for (const item of batch) {
    assert.ok(isProviderCommand(item));
    assert.ok((await send(item)).ok);
  }
  assert.equal(requests.length, 10);
  assert.deepEqual(
    [...new Set(requests)],
    batch.map((c) => c.model),
  );
  assert.ok((await send(batch[0])).ok);
  assert.equal(requests.length, 10);
  assert.ok(isProviderSettings(service.settings()));
  const ref = remoteRef(first().id, "m2", "codex");
  assert.ok(isRemoteRef(ref));
  assert.equal(remoteAgent(ref), "codex");
  assert.equal(remoteModel(ref), "m2");
  assert.ok(!isRemoteRef(ref + "#codex"));
  assert.ok(service.resolve(ref));
  assert.ok(!service.resolve(remoteRef(first().id, "m2")));
  assert.ok(!service.resolve(remoteRef(first().id, "m2", "claude-code")));
  requests.length = 0;
  for (const model of ["m7", "m200"]) assert.ok((await send(check(model))).ok);
  assert.deepEqual([...new Set(requests)], ["m7", "m200"]);
  const expired = check("m20");
  directory.push("m500");
  directory.splice(directory.indexOf("m2"), 1);
  assert.ok((await send({ type, action: "refresh", id: first().id })).ok);
  assert.ok(!(await send(expired)).ok);
  assert.equal(requests.length, 4);
  assert.equal(providerTargets(first()).length, 6);
  assert.equal(
    first().routing?.checks.find((c) => c.model === "m2")?.status,
    "retired",
  );
  assert.ok(!service.resolve(ref));
});
test("Routing v1: failure, cancellation, retry, removal and persistence across workspaces", async (t) => {
  const { add, service, send, first, check, create, requests } = fixture(t);
  await add("A");
  await send(check("m42"));
  await send(check("m41"));
  const cmd = check("m43");
  const pending = send(cmd);
  const concurrent = create();
  try {
    const duplicate = await concurrent.command(check("m43"), () => true);
    assert.equal(duplicate.ok, false);
    assert.equal(requests.filter((model) => model === "m43").length, 1);
  } finally {
    concurrent.close();
  }
  assert.ok((await send({ ...cmd, action: "cancel-check" })).ok);
  await pending;
  assert.deepEqual(
    first().routing?.checks.map((c) => c.status),
    ["limited", "invalid", "cancelled"],
  );
  const item = check("m6");
  await send(item);
  const other = create();
  try {
    assert.equal(providerTargets(other.settings().providers[0]).length, 1);
    assert.ok(
      (
        await send({
          type,
          action: "save",
          id: first().id,
          baseUrl: first().baseUrl,
          name: "New",
          key: "",
        })
      ).ok,
    );
    assert.equal(other.settings().providers[0].name, "New");
    const size = requests.length;
    assert.ok((await send({ ...check("m6"), action: "remove-model" })).ok);
    assert.equal(providerTargets(other.settings().providers[0]).length, 0);
    assert.ok(!(await send(item)).ok);
    assert.equal(requests.length, size);
  } finally {
    other.close();
    service.close();
  }
});
test("Routing v1: old connection JSON and credentials survive an additive upgrade", async (t) => {
  const { service, root, add, first, create } = fixture(t);
  await add("Legacy");
  const id = first().id;
  service.close();
  const db = new DatabaseSync(join(root, "providers", "settings.sqlite"));
  db.exec("DROP TABLE model_routing;DROP TABLE model_intent");
  const original = db.prepare("SELECT body FROM connection").get()?.body;
  db.close();
  const next = create();
  try {
    const p = next.settings().providers[0];
    assert.equal(p.id, id);
    assert.equal(p.models.length, 300);
    assert.deepEqual(providerTargets(p), []);
    const db2 = new DatabaseSync(join(root, "providers", "settings.sqlite"));
    try {
      assert.equal(
        db2.prepare("SELECT body FROM connection").get()?.body,
        original,
      );
    } finally {
      db2.close();
    }
  } finally {
    next.close();
  }
});
test("Import previews retain distinct Codex sources, skip unrelated tables and credentials", (t) => {
  const { root } = fixture(t);
  mkdirSync(join(root, ".codex"));
  const secret = randomUUID();
  writeFileSync(
    join(root, ".codex", "config.toml"),
    [
      'model_provider="a"',
      'model="m1"',
      "[model_providers.a]",
      'base_url="https://a.test/v1"',
      'experimental_bearer_token="' + secret + '"',
      "[unrelated]",
      'base_url="https://wrong.test/v1"',
      "[model_providers.b]",
      'base_url="https://b.test/v1"',
    ].join("\n"),
  );
  const sources = stationSources(root);
  assert.deepEqual(
    sources.map((x) => x.name),
    ["a", "b"],
  );
  assert.equal(sources[0].model, "m1");
  assert.ok(!JSON.stringify(sources).includes(secret));
});

test("Reimport a renamed provider from an explicit local preview and preserve the other stations", async (t) => {
  const { root, send, first, create, requests, add } = fixture(t);
  mkdirSync(join(root, ".codex"));
  const configure = (model: string) =>
    writeFileSync(
      join(root, ".codex", "config.toml"),
      'model_provider = "a"\nmodel = "' +
        model +
        '"\nmodel_reasoning_effort = "high"\n[model_providers.a]\nbase_url = "https://relay.test/v1"',
    );
  const preview = async () => {
    const result = await send({ type, action: "discover-local" });
    assert.ok(
      "providerDiscovery" in result &&
        result.providerDiscovery?.stations?.length,
    );
    return result.providerDiscovery.stations[0];
  };
  configure("m12");
  const source = await preview();
  assert.equal(first(), undefined);
  const cmd = {
    type,
    action: "save" as const,
    source,
    baseUrl: source.baseUrl,
    name: "My relay",
    key: randomUUID(),
  };
  assert.ok(isProviderCommand(cmd));
  assert.ok((await send(cmd)).ok);
  const id = first().id;
  assert.ok((await add("B")).ok);
  configure("m13");
  const updated = await preview();
  assert.deepEqual(first().routing?.source, source);
  assert.ok(!(await send({ ...cmd, id, key: "" })).ok);
  assert.ok((await send({ ...cmd, id, source: updated, key: "" })).ok);
  const reopened = create();
  try {
    const stations = reopened.settings().providers;
    assert.equal(stations.length, 2);
    assert.equal(stations[0].name, cmd.name);
    assert.equal(stations[0].id, id);
    assert.equal(stations[0].routing?.source?.model, "m13");
    assert.equal(stations[0].routing?.source?.effort, "high");
    assert.deepEqual(requests, []);
  } finally {
    reopened.close();
  }
});

test("An unavailable Codex does not block the desktop workspace, provider settings or Corax conversations", async () => {
  const root = mkdtempSync(join(tmpdir(), "corax-lazy-runner-"));
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  const cli = new FakeCodex();
  let starts = 0;
  cli.start = async () => {
    starts++;
    throw Error("unavailable");
  };
  const f = await startPortFixture(
    root,
    workspace,
    "dev-lazy-test",
    cli,
    undefined,
    undefined,
    "workspace",
    true,
  );
  const list = () => sendCommand(f, randomUUID(), { type, action: "list" });
  try {
    assert.ok((await list()).ok);
    assert.equal(starts, 0);
    assert.equal(
      (await sendCommand(f, randomUUID(), { type: "models.list" })).ok,
      false,
    );
    assert.equal(starts, 1);
    assert.ok((await list()).ok);
    assert.ok(
      (
        await sendCommand(f, randomUUID(), {
          type: "session.create",
          historySource: "corax",
        })
      ).ok,
    );
    assert.equal(cli.threadStarts, 0);
  } finally {
    await f.close();
  }
});
