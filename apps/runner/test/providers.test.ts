import { LegacyApiProviders } from "./fixtures/legacy-api.js";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import test from "node:test";
import {
  defaultPolicy,
  emptyManagedSettings,
  isHandoff,
  isMemoryRecord,
  isPlanView,
  isRunFact,
  isProviderSettings,
  isProviderCommand,
  providerUrl,
  remoteRef,
  record,
  isRemoteModel,
  type ProviderCommand,
} from "@corax/protocol";
import { Providers } from "../src/providers/service.js";
import { completion, responseReceipt } from "../src/providers/compatible.js";
import type { Vault } from "../src/providers/credentials.js";
import {
  startFixture,
  openFixture,
  sendCommand,
  waitForMessage,
  type Fixture,
} from "./fixtures/runner-server.js";

const type = "provider.manage" as const;
function memoryVault() {
  const entries = new Map<string, string>();
  let rejectDelete = false;
  const vault: Vault = (id) => ({
    getPassword: () => entries.get(id) ?? null,
    setPassword: (key) => {
      entries.set(id, key);
    },
    deletePassword: () => !rejectDelete && entries.delete(id),
  });
  return {
    entries,
    vault,
    lock: (value: boolean) => {
      rejectDelete = value;
    },
  };
}
const connection = (name: string) => ({
  type,
  action: "save" as const,
  name,
  key: randomUUID(),
  baseUrl: `https://${name}.example/v1`,
});
function catalog(...models: string[]) {
  return Response.json({ data: models.map((id) => ({ id })) });
}
function reply(item: unknown) {
  return Response.json({
    choices: [
      { finish_reason: "stop", message: { content: JSON.stringify(item) } },
    ],
  });
}
async function event(f: Fixture, name: string) {
  const msg = await waitForMessage(
    f.socket,
    (m) => record(m.event) && m.event.type === name,
  );
  assert(record(msg.event) && record(msg.event.payload));
  return msg.event.payload;
}
function checkFiles(history: string, secrets: string[]) {
  const dir = join(dirname(history), "providers");
  for (const f of readdirSync(dir)) {
    const content = readFileSync(join(dir, f));
    assert(
      !secrets.some((secret) => content.includes(secret)),
      "sensitive configuration",
    );
  }
}

test("provider settings and credentials keep one Corax identity across workspaces", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-global-provider-"));
  const workspaceA = join(root, "workspace-a");
  const workspaceB = join(root, "workspace-b");
  const globalDatabase = join(
    root,
    ".corax",
    "data",
    "providers",
    "settings.sqlite",
  );
  mkdirSync(workspaceA);
  mkdirSync(workspaceB);
  const vaultState = memoryVault();
  const request: typeof fetch = async (url) =>
    String(url).endsWith("/models")
      ? catalog("model-a", "model-b")
      : reply("ok");
  const first = new Providers(
    join(workspaceA, "history.sqlite"),
    vaultState.vault,
    request,
    globalDatabase,
  );
  const second = new Providers(
    join(workspaceB, "history.sqlite"),
    vaultState.vault,
    request,
    globalDatabase,
  );
  t.after(() => {
    first.close();
    second.close();
    rmSync(root, { recursive: true, force: true });
  });
  const saved = await first.command(connection("shared"), () => false);
  assert(saved.ok);
  const firstSettings = first.settings();
  assert.equal(firstSettings.providers.length, 1);
  const ref = remoteRef(firstSettings.providers[0].id, "model-a");
  assert(
    (
      await first.command(
        { type, action: "roles", plan: ref, exec: ref },
        () => true,
      )
    ).ok,
  );
  const secondSettings = second.settings();
  assert.deepEqual(secondSettings.providers, first.settings().providers);
  assert.equal(secondSettings.plan, ref);
  assert.equal(secondSettings.exec, ref);
  const settings = {
    ...emptyManagedSettings(),
    tool: ref,
    summary: ref,
    fallback: ref,
    profiles: [
      {
        id: randomUUID(),
        name: "Review",
        target: ref,
        enabled: true,
        idleSeconds: 30,
        disabledMcp: [],
        readOnlyWorkflows: true,
        requireApproval: true,
      },
    ],
  };
  const configure = { type, action: "managed", settings } as const;
  assert(isProviderCommand(configure));
  assert((await first.command(configure, () => true)).ok);
  assert.deepEqual(second.settings().managed, { ...settings, revision: 1 });
  const stale = await second.command(configure, () => true);
  assert("error" in stale);
  assert.equal(stale.error.code, "binding_changed");
  const duplicate = {
    ...settings.profiles[0],
    name: "Ｒeview",
    id: randomUUID(),
    enabled: false,
  };
  assert(
    !isProviderCommand({
      ...configure,
      settings: { ...settings, profiles: [...settings.profiles, duplicate] },
    }),
  );
  assert.equal(first.settings().managed?.revision, 1);
  assert.equal(vaultState.entries.size, 1);
});
test("provider command and URL boundaries refuse ambiguous credentials, remote HTTP and oversized model names", () => {
  const cmd = connection("alpha");
  for (const url of [
    "http://anything.example",
    "https://user@example.org",
    "https://:x@example.org",
    "https://a.example?token=x",
    "https://a.example/#",
    "https://a.example\\@b.example",
    "file:///tmp/file",
  ])
    assert(!isProviderCommand({ ...cmd, baseUrl: url }));
  assert.equal(
    providerUrl("http://127.0.0.1:8888/v1/"),
    "http://127.0.0.1:8888/v1",
  );
  assert.equal(providerUrl("http://[::1]:9000/"), "http://[::1]:9000");
  assert(!isProviderCommand({ ...cmd, key: "bad\nkey" }));
  assert(!isProviderCommand({ ...cmd, extra: true }));
  assert(!isRemoteModel("𠀀".repeat(128)));
  assert(
    !isProviderSettings({
      providers: [],
      plan: "",
      exec: "",
      pending: false,
      key: cmd.key,
    }),
  );
});

test("compatible API receipts retain an explicitly reported cached input count", () => {
  assert.deepEqual(
    responseReceipt({
      model: "model-a",
      usage: {
        prompt_tokens: 100,
        completion_tokens: 20,
        total_tokens: 120,
        prompt_tokens_details: { cached_tokens: 75, ignored: "field" },
      },
    }),
    {
      model: "model-a",
      usage: { input: 100, output: 20, total: 120, cachedInput: 75 },
    },
  );
  assert.throws(
    () =>
      responseReceipt({
        model: "model-a",
        usage: {
          prompt_tokens: 100,
          completion_tokens: 20,
          total_tokens: 120,
          prompt_tokens_details: { cached_tokens: 101 },
        },
      }),
    /provider_response/,
  );
});

test("provider classification persists a user override per model", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-provider-classification-"));
  const vaultState = memoryVault();
  const service = new Providers(
    join(root, "history.sqlite"),
    vaultState.vault,
    async (url) =>
      String(url).endsWith("/models")
        ? catalog("gpt-6.2-sol", "claude-4.5-sonnet")
        : reply("ok"),
  );
  t.after(() => {
    service.close();
    rmSync(root, { recursive: true, force: true });
  });
  const saved = await service.command(connection("shared"), () => false);
  assert(saved.ok);
  const provider = service.settings().providers[0]!;
  assert.equal(provider.modelAgents?.["gpt-6.2-sol"]?.agentId, "codex");
  const classified = await service.command(
    {
      type,
      action: "classify",
      id: provider.id,
      model: "gpt-6.2-sol",
      agentId: "claude-code",
    },
    () => false,
  );
  assert(classified.ok);
  const next = service.settings().providers[0]!;
  assert.equal(next.modelAgents?.["gpt-6.2-sol"]?.agentId, "claude-code");
  assert.equal(next.modelAgents?.["gpt-6.2-sol"]?.source, "user");
  assert.equal(next.modelAgents?.["gpt-6.2-sol"]?.status, "confirmed");
});

test("provider probe reads a model catalog without persisting settings or credentials", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-provider-probe-"));
  const vaultState = memoryVault();
  let requests = 0;
  const key = randomUUID();
  const providers = new Providers(
    join(root, "history.sqlite"),
    vaultState.vault,
    async (url, init) => {
      requests++;
      assert.equal(String(url), "https://probe.example/v1/models");
      assert.equal(
        new Headers(init?.headers).get("authorization"),
        `Bearer ${key}`,
      );
      return catalog("gpt-5", "claude-4");
    },
  );
  t.after(() => {
    providers.close();
    rmSync(root, { recursive: true, force: true });
  });
  const result = await providers.command(
    {
      type,
      action: "probe",
      mode: "models",
      baseUrl: "https://probe.example/v1",
      key,
    },
    () => false,
  );
  assert.deepEqual(result, {
    ok: true,
    providerProbe: { models: ["claude-4", "gpt-5"] },
  });
  assert.equal(requests, 1);
  assert.equal(vaultState.entries.size, 0);
  assert.deepEqual(readdirSync(root), []);
});

test("local Codex discovery is preview-only until explicit import and persists globally", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-local-provider-discovery-"));
  const database = join(root, "providers.sqlite");
  const vaultState = memoryVault();
  const candidate = {
    id: "codex" as const,
    name: "Codex",
    executable: "/usr/local/bin/codex",
    version: "0.177.4",
    models: ["gpt-5-codex", "vendor/claude-test[1m]"],
    modelAgents: {
      "vendor/claude-test[1m]": {
        agentId: "unknown" as const,
        source: "system-rule" as const,
        status: "unknown" as const,
      },
      "gpt-5-codex": {
        agentId: "codex" as const,
        source: "runtime" as const,
        status: "confirmed" as const,
      },
    },
  };
  const providers = new Providers(
    undefined,
    vaultState.vault,
    fetch,
    database,
    async () => [candidate],
  );
  t.after(() => {
    providers.close();
    rmSync(root, { recursive: true, force: true });
  });
  const preview = await providers.command(
    { type, action: "discover-local" },
    () => true,
  );
  if (!preview.ok || !("providerDiscovery" in preview))
    throw new Error("discovery_failed");
  const discovery = preview.providerDiscovery;
  if (!discovery) throw new Error("discovery_missing");
  assert.equal(providers.settings().local, undefined);
  const imported = await providers.command(
    {
      type,
      action: "import-local",
      discoveryId: discovery.discoveryId,
    },
    () => true,
  );
  if (!imported.ok || !("providers" in imported))
    throw new Error("import_failed");
  const importedProviders = imported.providers;
  if (!importedProviders?.local) throw new Error("import_missing");
  assert.deepEqual(importedProviders.local, candidate);
  providers.close();
  const reopened = new Providers(undefined, vaultState.vault, fetch, database);
  try {
    assert.deepEqual(reopened.settings().local, candidate);
  } finally {
    reopened.close();
  }
});

test("failed local rediscovery invalidates the preview without an API error or import", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-local-reload-"));
  let model = "gpt-test[1m]";
  const provider = new Providers(
    undefined,
    memoryVault().vault,
    fetch,
    join(root, "settings.sqlite"),
    async () => [
      {
        id: "codex",
        name: "Codex",
        executable: "/bin/codex",
        version: "0.177.4",
        models: [model],
      },
    ],
  );
  t.after(() => {
    provider.close();
    rmSync(root, { recursive: true, force: true });
  });
  const discover = () =>
    provider.command({ type, action: "discover-local" }, () => true);
  const first = await discover();
  assert.ok("providerDiscovery" in first && first.providerDiscovery);
  model = "remote:reserved";
  const failed = await discover();
  assert.ok(
    "error" in failed && failed.error.code === "provider_discovery_failed",
  );
  const stale = await provider.command(
    {
      type,
      action: "import-local",
      discoveryId: first.providerDiscovery.discoveryId,
    },
    () => true,
  );
  assert.ok(
    "error" in stale && stale.error.code === "provider_discovery_expired",
  );
  assert.equal(provider.settings().local, undefined);
});

test("catalog errors and credential echo are rejected, rotation and removal survive cleanup failure and reopen", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-provider-"));
  const history = join(root, "history.sqlite");
  const v = memoryVault();
  const a = connection("a");
  let response = () => catalog("z", "a", "a");
  const create = () =>
    new LegacyApiProviders(history, v.vault, async () => response());
  let service = create();
  t.after(() => {
    service.close();
    rmSync(root, { recursive: true, force: true });
  });
  const manage = (input: ProviderCommand) =>
    service.command(input, (id) => !!service.resolve(id));
  for (const [factory, code] of [
    [() => new Response(null, { status: 401 }), "provider_auth"],
    [() => new Response(null, { status: 429 }), "provider_rejected"],
    [() => catalog(), "provider_empty"],
    [() => catalog(a.key), "provider_response"],
    [() => new Response("x".repeat(1024 * 1024 + 1)), "provider_response"],
    [
      () => {
        throw new Error(a.key);
      },
      "provider_network",
    ],
  ] as const) {
    response = factory;
    const result = await manage(a);
    assert("error" in result && result.error.code === code);
    assert(!JSON.stringify(result).includes(a.key));
    assert.equal(v.entries.size, 0);
  }
  response = () => catalog("z", "a", "a");
  assert((await manage(a)).ok);
  const first = service.settings().providers[0];
  assert.deepEqual(first.models, ["a", "z"]);
  const ref = remoteRef(first.id, "z");
  assert((await manage({ type, action: "roles", plan: ref, exec: ref })).ok);
  service.close();
  service = create();
  assert.equal(service.settings().exec, ref);
  assert.equal(service.settings().plan, ref);
  assert(!(await manage({ ...a, id: first.id, key: randomUUID() })).ok);
  assert(!(await manage({ ...a, name: "A" })).ok);
  assert(
    !(
      await manage({
        ...a,
        id: first.id,
        key: "",
        baseUrl: "https://new.example",
      })
    ).ok,
  );
  response = () => catalog("a");
  assert((await manage({ type, action: "refresh", id: first.id })).ok);
  assert(!service.resolve(ref));
  assert.equal(service.settings().plan, ref);
  await assert.rejects(
    service.generate(ref, "task", new AbortController().signal),
    /model_not_available/,
  );
  for (const exec of [ref, ""])
    assert((await manage({ type, action: "roles", plan: "", exec })).ok);
  const replacement = { ...a, id: first.id, key: randomUUID() };
  assert((await manage(replacement)).ok);
  assert.equal(v.entries.size, 1);
  assert(![...v.entries.values()].includes(a.key));
  const next = service.settings().providers[0];
  assert.notEqual(next.id, first.id);
  checkFiles(history, [a.key, replacement.key]);
  v.lock(true);
  assert(!(await manage({ type, action: "remove", id: next.id })).ok);
  service.close();
  service = create();
  assert(service.settings().pending);
  assert.deepEqual(service.settings().providers, []);
  v.lock(false);
  assert((await manage({ type, action: "cleanup" })).ok);
  assert(!service.settings().pending);
  assert.equal(v.entries.size, 0);
});

test("remote completions reject tool calls and credential echoes", async () => {
  const a = connection("alpha");
  for (const message of [
    { content: "text", tool_calls: [{}] },
    { content: `key: ${a.key}` },
  ])
    await assert.rejects(
      completion(
        a.baseUrl,
        a.key,
        "one",
        "input",
        new AbortController().signal,
        async () =>
          Response.json({ choices: [{ finish_reason: "stop", message }] }),
      ),
      /provider_response/,
    );
});

test(
  "a local independent reporter blocks cross-service orchestration, not ordinary chat",
  { skip: process.platform !== "darwin" },
  async (t) => {
    let calls = 0;
    const request: typeof fetch = async (url) => {
      if (String(url).endsWith("/models")) return catalog("text");
      calls++;
      return reply("hello");
    };
    const f = await openFixture(
      undefined,
      (path) => new Providers(path, memoryVault().vault, request),
    );
    t.after(() => f.close());
    const send = (cmd: Parameters<typeof sendCommand>[2]) =>
      sendCommand(f, randomUUID(), cmd);
    const reporter = { instanceId: `codex:${"1".repeat(32)}`, model: "audit" };
    const port = Object.assign(f.codex, {
      providerInstanceId: reporter.instanceId,
    });
    port.models = [
      { id: "audit", name: "audit", isDefault: true, efforts: [] },
    ];
    const set = {
      type: "policy.set" as const,
      policy: { ...defaultPolicy, reporter },
    };
    port.identity.version = "unknown";
    assert.equal((await send(set)).error?.code, "reporter_unavailable");
    port.identity.version = "0.177.4";
    assert((await send(set)).ok);
    const config = await send(connection("mock"));
    assert("providers" in config && isProviderSettings(config.providers));
    const main = remoteRef(config.providers.providers[0].id, "text");
    const { sessionId } = await send({ type: "session.create" });
    assert(sessionId);
    const plan = {
      type: "turn.send" as const,
      main,
      sessionId,
      text: "/corax orchestrate check",
    };
    assert.equal((await send(plan)).error?.code, "reporter_unavailable");
    port.identity.version = "unknown";
    assert.equal(
      (await send({ ...plan, main: "codex" })).error?.code,
      "reporter_unavailable",
    );
    port.identity.version = "0.177.4";
    assert.equal(calls, 0);
    assert.equal(port.turnStarts, 0);
    const done = event(f, "turn.completed");
    assert((await send({ ...plan, text: "hello" })).ok);
    await done;
    assert.equal(calls, 1);
    assert.equal(port.turnStarts, 0);
    assert.deepEqual(readdirSync(f.workspace), [".corax"]);
  },
);

test("returning to a same-name API model uses the original connection, not a new role or a Codex default", async (t) => {
  const calls: string[] = [];
  const a = connection("primary"),
    b = connection("independent");
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith("/models")) return catalog("same");
    const prompt = JSON.parse(String(init?.body)).messages[0].content;
    calls.push(String(url));
    if (prompt.startsWith("Complete ONLY this approved step"))
      return reply({ summary: "done", files: [] });
    return reply({
      summary: "check",
      risks: [],
      steps: [
        {
          stepId: "check",
          title: "read",
          description: "inspect",
          dependsOn: [],
          executorProfileId: "custom",
          allowedCapabilities: ["read"],
          workspaceScope: [],
          expectedArtifacts: [],
          acceptanceCriteria: ["check"],
          timeout: 30,
          retryPolicy: { maxRetries: 0 },
        },
      ],
    });
  };
  const f = await openFixture(
    undefined,
    (path) => new LegacyApiProviders(path, memoryVault().vault, request),
  );
  t.after(f.close);
  const send = (cmd: Parameters<typeof sendCommand>[2]) =>
    sendCommand(f, randomUUID(), cmd);
  assert((await send(a)).ok);
  const result = await send(b);
  assert("providers" in result && isProviderSettings(result.providers));
  const [main, executor] = result.providers.providers.map((p) =>
    remoteRef(p.id, "same"),
  );
  assert(
    (
      await send({
        type: "policy.set",
        policy: { ...defaultPolicy, report: "manual" },
      })
    ).ok,
  );
  const { sessionId } = await send({ type: "session.create" });
  assert(sessionId);
  const planned = event(f, "plan.revised");
  const finished = event(f, "turn.completed");
  assert(
    (
      await send({
        type: "turn.send",
        sessionId,
        main,
        executor,
        text: "@executor inspect",
      })
    ).ok,
  );
  const source = await planned;
  await finished;
  assert(isPlanView(source));
  const adjust = async (
    r: typeof source.revision,
    id: string,
    restore?: string,
  ) => {
    const next = event(f, "plan.revised");
    const res = await send({
      type: "plan.adjust",
      sessionId,
      revisionId: r.revisionId,
      hash: r.hash,
      executor: id,
      stepId: "check",
      dependsOn: [],
      restore,
    });
    assert(res.ok, JSON.stringify(res.error));
    const view = await next;
    assert(isPlanView(view) && !view.review);
    return view.revision;
  };
  const byMain = await adjust(source.revision, "main");
  assert.equal(byMain.executors?.[0].ref, main);
  assert(
    (await send({ type, action: "roles", exec: main, plan: executor })).ok,
  );
  const returned = await adjust(byMain, "custom", source.revision.hash);
  assert.equal(returned.executors?.[0].ref, executor);
  assert.equal(returned.plannerRef, main);
  const scope = {
    sessionId,
    revisionId: returned.revisionId,
    hash: returned.hash,
  };
  assert.deepEqual(calls, [a.baseUrl + "/chat/completions"]);
  assert(
    (await send({ ...scope, type: "plan.review", decision: "approved" })).ok,
  );
  const graph = event(f, "workflow.graph");
  assert((await send({ ...scope, type: "run.start" })).ok);
  assert.equal((await graph).status, "completed");
  assert.deepEqual(calls, [
    a.baseUrl + "/chat/completions",
    b.baseUrl + "/chat/completions",
  ]);
  assert.equal(f.codex.turnStarts, 0);
});

test("bridge: two providers route Plan → approved Exec → original Plan assessment; cancellation never dispatches to Codex", async (t) => {
  const v = memoryVault();
  const a = connection("alpha"),
    b = connection("beta");
  const calls: string[] = [];
  let history = "";
  let block = false;
  const request: typeof fetch = async (url, init) => {
    const source = String(url).startsWith(a.baseUrl) ? a : b;
    if (
      init?.redirect !== "error" ||
      new Headers(init.headers).get("Authorization") !== `Bearer ${source.key}`
    )
      return new Response(null, { status: 403 });
    if (url === `${source.baseUrl}/models`)
      return catalog(source === a ? "plan-a" : "exec-b");
    assert.equal(url, `${source.baseUrl}/chat/completions`);
    const { model, messages } = JSON.parse(String(init.body));
    const prompt = messages[0].content;
    assert(!prompt.includes("exec-preference-only"));
    calls.push(`${source.name}:${model}`);
    if (block)
      return new Promise((_resolve, reject) =>
        init.signal?.addEventListener(
          "abort",
          () => reject(new Error("aborted")),
          { once: true },
        ),
      );
    if (prompt.startsWith("Review the execution evidence"))
      return reply({
        result: "needs_review",
        summary: "File created, check its contents.",
      });
    if (prompt.startsWith("Complete ONLY this approved step"))
      return reply({
        summary: "ready",
        files: [{ path: "result.txt", text: "confirmed" }],
      });
    assert(prompt.includes('"executorProfileId":"custom"'));
    return reply({
      summary: "create a file",
      risks: [],
      steps: [
        {
          stepId: "make",
          title: "create result",
          description: "write confirmed",
          dependsOn: [],
          executorProfileId: "custom",
          allowedCapabilities: ["create"],
          workspaceScope: ["result.txt"],
          expectedArtifacts: ["result.txt"],
          acceptanceCriteria: ["check output"],
          timeout: 30,
          retryPolicy: { maxRetries: 0 },
        },
      ],
    });
  };
  const f = await openFixture(undefined, (path) => {
    history = path;
    return new LegacyApiProviders(path, v.vault, request);
  });
  t.after(() => f.close());
  const send = (cmd: ProviderCommand, id = randomUUID()) =>
    sendCommand(f, id, cmd);
  const requestId = randomUUID();
  const initial = await send(a, requestId);
  assert(initial.ok);
  assert.deepEqual(await send(a, requestId), initial);
  assert(!(await send({ ...a, key: randomUUID() }, requestId)).ok);
  const config = await send(b);
  assert("providers" in config && isProviderSettings(config.providers));
  const [pa, pb] = config.providers.providers;
  const roles = {
    type,
    action: "roles" as const,
    plan: remoteRef(pa.id, "plan-a"),
    exec: remoteRef(pb.id, "exec-b"),
  };
  assert((await send(roles)).ok);
  const proposal = await sendCommand(f, "memory", {
    type: "memory.propose",
    key: "style",
    value: "exec-preference-only",
    days: 1,
    scope: "execution",
  });
  assert(
    "memories" in proposal &&
      Array.isArray(proposal.memories) &&
      isMemoryRecord(proposal.memories[0]),
  );
  assert(
    (
      await sendCommand(f, "activate", {
        type: "memory.confirm",
        id: proposal.memories[0].id,
        executor: roles.exec,
      })
    ).ok,
  );
  assert(!(await send({ type, action: "remove", id: pa.id })).ok);
  const { sessionId } = await sendCommand(f, "new", { type: "session.create" });
  assert(sessionId);
  const plan = {
    type: "turn.send" as const,
    sessionId,
    main: roles.plan,
    executor: roles.exec,
    text: "/corax orchestrate create result.txt",
  };
  const revisionEvent = event(f, "plan.revised");
  assert((await sendCommand(f, "plan", plan)).ok);
  const view = await revisionEvent;
  assert(isPlanView(view));
  const { revisionId, hash, executors, plannerRef } = view.revision;
  assert.equal(plannerRef, roles.plan);
  assert.equal(executors?.[0].ref, roles.exec);
  const run = { type: "run.start" as const, revisionId, hash, sessionId };
  assert(!(await sendCommand(f, "early", run)).ok);
  assert(!existsSync(join(f.workspace, "result.txt")));
  assert.deepEqual(calls, ["alpha:plan-a"]);
  assert((await send({ ...roles, plan: roles.exec, exec: roles.plan })).ok);
  assert(
    (
      await sendCommand(f, "approve", {
        ...run,
        type: "plan.review",
        decision: "approved",
      })
    ).ok,
  );
  const finished = Promise.all([
    event(f, "workflow.graph"),
    event(f, "workflow.assessed"),
  ]);
  assert((await sendCommand(f, "run", run)).ok);
  const [graph, assessment] = await finished;
  assert.equal(graph.status, "completed");
  assert.equal(assessment.model, "alpha · plan-a");
  assert.equal(assessment.result, "needs_review");
  assert.equal(
    readFileSync(join(f.workspace, "result.txt"), "utf8"),
    "confirmed",
  );
  assert.deepEqual(calls, ["alpha:plan-a", "beta:exec-b", "alpha:plan-a"]);
  block = true;
  const preview = await sendCommand(f, "preview-next", {
    type: "agent.handoff",
    sessionId,
    target: roles.exec,
  });
  assert(
    "handoff" in preview &&
      preview.handoff &&
      typeof preview.handoff === "object" &&
      "digest" in preview.handoff,
  );
  assert(
    (
      await sendCommand(f, "again", {
        ...plan,
        main: roles.exec,
        handoff: String(preview.handoff.digest),
      })
    ).ok,
  );
  const stopped = event(f, "turn.interrupted");
  assert(
    (await sendCommand(f, "stop", { type: "turn.interrupt", sessionId })).ok,
  );
  await stopped;
  assert.equal(f.codex.interruptCalls, 0);
  assert.equal(f.codex.turnStarts, 0);
  const chat = {
    type: "turn.send" as const,
    sessionId,
    text: "hello",
    main: "codex",
  };
  assert.equal(
    (await sendCommand(f, "skip-handoff", chat)).error?.code,
    "handoff_required",
  );
  assert.equal(f.codex.turnStarts, 0);
  const consent = await sendCommand(f, "preview-return", {
    type: "agent.handoff",
    sessionId,
    target: "codex",
  });
  assert("handoff" in consent && isHandoff(consent.handoff));
  assert(
    (await sendCommand(f, "chat", { ...chat, handoff: consent.handoff.digest }))
      .ok,
  );
  assert.equal(f.codex.turnStarts, 1);
  f.codex.emitNotification("turn/completed", {
    threadId: "thread-1",
    turn: { id: "turn-1", status: "completed" },
  });
  checkFiles(history, [a.key, b.key]);
  for (const key of [a.key, b.key])
    assert(
      !JSON.stringify([initial, config, view, graph, assessment]).includes(key),
    );
});

test("vault access failure or collision before write never deletes an unknown credential", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-vault-"));
  let writes = 0;
  let reads = 0;
  const store = new Providers(
    join(root, "history.sqlite"),
    () => ({
      getPassword: () => {
        if (!reads++) throw new Error("locked");
        return randomUUID();
      },
      setPassword: () => {
        writes++;
      },
      deletePassword: () => {
        writes++;
        return false;
      },
    }),
    async () => catalog("model"),
  );
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  for (const name of ["test", "other"]) {
    const r = await store.command(connection(name), () => false);
    assert("error" in r && r.error.code === "provider_vault");
    assert(!store.settings().pending);
  }
  assert.equal(writes, 0);
});

test("shutdown during a catalog fetch cannot commit a late response", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-catalog-"));
  const v = memoryVault();
  let finish!: (response: Response) => void;
  const pending = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const store = new LegacyApiProviders(
    join(root, "history.sqlite"),
    v.vault,
    () => pending,
  );
  t.after(() => {
    store.close();
    rmSync(root, { recursive: true, force: true });
  });
  const saving = store.command(connection("test"), () => false);
  const busy = await store.command({ type, action: "list" }, () => false);
  assert("error" in busy && busy.error.code === "provider_busy");
  store.stop();
  finish(catalog("model"));
  assert(!(await saving).ok);
  assert.equal(v.entries.size, 0);
  assert.deepEqual(store.settings().providers, []);
});

for (const scenario of [
  "missing",
  "revoked",
  "identityRotated",
  "secondOnly",
  "invalidUsage",
  "forged",
  "cold",
  "stale",
  "inFlight",
] as const)
  test(`paired API plan: ${scenario}`, async (t) => {
    const calls: string[] = [];
    const vault = memoryVault().vault;
    let requestStarted!: () => void;
    const workerRequestStarted = new Promise<void>((resolve) => {
      requestStarted = resolve;
    });
    const request: typeof fetch = async (url, init) => {
      if (String(url).endsWith("/models")) return catalog("planner", "worker");
      const { model } = JSON.parse(String(init?.body));
      calls.push(`${new URL(String(url)).hostname}:${model}`);
      if (model === "worker") {
        if (scenario === "inFlight") {
          requestStarted();
          const signal = init?.signal;
          if (!signal) throw new Error("missing request signal");
          return new Promise<Response>((_resolve, reject) => {
            const abort = () => reject(signal.reason);
            if (signal.aborted) abort();
            else signal.addEventListener("abort", abort, { once: true });
          });
        }
        const first = new URL(String(url)).hostname === "first.example";
        const content = {
          summary: "done",
          files: [],
          ...(first && scenario === "forged"
            ? { apiResponse: { model: "invented" } }
            : {}),
        };
        return Response.json({
          ...(first
            ? {
                model: "reported",
                usage: {
                  prompt_tokens: 8,
                  completion_tokens: 0,
                  total_tokens: scenario === "invalidUsage" ? 9 : 8,
                },
              }
            : {}),
          choices: [
            {
              finish_reason: "stop",
              message: { content: JSON.stringify(content) },
            },
          ],
        });
      }
      return reply({
        summary: "review",
        risks: [],
        steps: ["custom", "custom2"]
          .slice(0, scenario === "missing" ? 1 : 2)
          .map((executorProfileId, i) => ({
            stepId: `s${i}`,
            title: "inspect",
            description: "inspect",
            dependsOn: scenario === "inFlight" && i === 1 ? ["s0"] : [],
            executorProfileId,
            allowedCapabilities: ["read"],
            workspaceScope: [],
            expectedArtifacts: [],
            acceptanceCriteria: ["check"],
            timeout: 30,
            retryPolicy: { maxRetries: 0 },
          })),
      });
    };
    const providers = (path: string) =>
      new LegacyApiProviders(path, vault, request);
    let f = await openFixture(undefined, providers);
    const runFacts: unknown[] = [];
    f.socket.on("message", (data) => {
      try {
        const message: unknown = JSON.parse(data.toString());
        if (
          record(message) &&
          record(message.event) &&
          message.event.type === "run.fact"
        )
          runFacts.push(message.event.payload);
      } catch {
        // Ignore unrelated invalid fixture messages.
      }
    });
    t.after(() => f.close());
    const send = (cmd: Parameters<typeof sendCommand>[2]) =>
      sendCommand(f, randomUUID(), cmd);
    assert((await send(connection("first"))).ok);
    const saved = await send(connection("second"));
    assert("providers" in saved && isProviderSettings(saved.providers));
    const [first, second] = saved.providers.providers;
    const main = remoteRef(first.id, "planner"),
      executor = remoteRef(first.id, "worker"),
      secondExecutor = remoteRef(second.id, "worker");
    assert(
      (
        await send({
          type: "policy.set",
          policy: {
            ...defaultPolicy,
            mode: "manual",
            participation: "coordinate",
            report: "manual",
          },
        })
      ).ok,
    );
    const { sessionId } = await send({
      type: "session.create",
      historySource: "corax",
    });
    assert(sessionId);
    const intent = {
      type: "turn.send",
      sessionId,
      historySource: "corax",
      messageId: randomUUID(),
      text: "@executor inspect",
      main,
      executor,
      secondExecutor,
    } as const;
    const plan = event(
        f,
        scenario === "missing" ? "plan.invalid" : "plan.revised",
      ),
      done = event(f, "turn.completed");
    assert((await send(intent)).ok);
    const view = await plan;
    await done;
    assert.deepEqual(calls, ["first.example:planner"]);
    if (scenario === "missing") {
      assert.equal(view.code, "invalid_plan");
      return;
    }
    assert(isPlanView(view));
    assert.deepEqual(
      view.revision.executors?.map((p) => p.ref),
      [executor, secondExecutor],
    );
    let scope = {
      sessionId,
      revisionId: view.revision.revisionId,
      hash: view.revision.hash,
    };
    if (scenario === "secondOnly") {
      const change = event(f, "plan.revised");
      assert(
        (
          await send({
            type: "plan.adjust",
            ...scope,
            executor: "custom2",
            stepId: "s0",
            dependsOn: [],
          })
        ).ok,
      );
      const next = await change;
      assert(isPlanView(next));
      assert.deepEqual(
        next.revision.executors?.map((p) => p.id),
        ["custom2"],
      );
      scope = {
        sessionId,
        revisionId: next.revision.revisionId,
        hash: next.revision.hash,
      };
    }
    if (scenario === "cold" || scenario === "stale") {
      f.socket.close();
      await f.stopRunner();
      f = await startFixture(
        f.projectRoot,
        f.workspace,
        "dev-paired-reopen",
        undefined,
        providers,
      );
      assert(
        (
          await send({
            type: "session.open",
            sessionId,
            historySource: "corax",
          })
        ).ok,
      );
      assert.equal(
        (await send({ ...intent, secondExecutor: main })).error?.code,
        "request_id_conflict",
      );
      assert.equal(
        (
          await send({
            ...scope,
            type: "plan.review",
            decision: "approved",
            hash: "0".repeat(64),
          })
        ).error?.code,
        "stale_review",
      );
      if (scenario === "stale") {
        assert((await send({ type, action: "remove", id: second.id })).ok);
        assert.equal(
          (await send({ ...scope, type: "plan.review", decision: "approved" }))
            .error?.code,
          "stale_review",
        );
        assert.deepEqual(calls, ["first.example:planner"]);
        return;
      }
    }
    assert(
      (await send({ ...scope, type: "plan.review", decision: "approved" })).ok,
    );
    assert.deepEqual(calls, ["first.example:planner"]);
    if (scenario === "identityRotated") {
      const rotated = await send({
        ...connection("rotated"),
        id: first.id,
      });
      assert("providers" in rotated && isProviderSettings(rotated.providers));
      assert.notEqual(rotated.providers.providers[0].id, first.id);
      assert.equal(
        (await send({ ...scope, type: "run.start" })).error?.code,
        "run_refused",
      );
      assert.deepEqual(calls, ["first.example:planner"]);
      assert.deepEqual(runFacts, []);
      return;
    }
    if (scenario === "revoked") {
      assert((await send({ type, action: "remove", id: second.id })).ok);
      assert.equal(
        (await send({ ...scope, type: "run.start" })).error?.code,
        "run_refused",
      );
      assert.deepEqual(calls, ["first.example:planner"]);
      assert.deepEqual(runFacts, []);
      assert.equal(f.codex.turnStarts, 0);
      return;
    }
    const graph =
      scenario === "inFlight" ? undefined : event(f, "workflow.graph");
    const bound =
      scenario === "inFlight"
        ? waitForMessage(
            f.socket,
            (m) =>
              record(m.event) &&
              m.event.type === "run.fact" &&
              record(m.event.payload) &&
              m.event.payload.state === "bound" &&
              typeof m.event.payload.callId === "string",
          )
        : undefined;
    assert((await send({ ...scope, type: "run.start" })).ok);
    if (scenario === "inFlight") {
      assert(bound);
      const boundMessage = await bound;
      assert(record(boundMessage.event) && record(boundMessage.event.payload));
      const callId = boundMessage.event.payload.callId;
      assert.equal(typeof callId, "string");
      await workerRequestStarted;
      assert.equal(calls.filter((call) => call.endsWith(":worker")).length, 1);

      f.socket.close();
      await f.stopRunner();
      f = await startFixture(
        f.projectRoot,
        f.workspace,
        "dev-paired-inflight-reopen",
        undefined,
        providers,
      );
      assert(
        (
          await send({
            type: "session.open",
            sessionId,
            historySource: "corax",
          })
        ).ok,
      );
      const recovered = await send({
        type: "session.replay",
        historySource: "corax",
        sessionId,
        lastSeq: 0,
      });
      assert(
        recovered.ok &&
          "events" in recovered &&
          Array.isArray(recovered.events),
      );
      const facts = recovered.events.map((e) => e.payload).filter(isRunFact);
      assert.equal(facts.filter((fact) => fact.state === "dispatch").length, 1);
      const bindings = facts.filter((fact) => fact.state === "bound");
      assert.equal(bindings.length, 1);
      assert.equal(bindings[0].callId, callId);
      assert(
        !facts.some(
          (fact) => fact.state === "retry" || fact.state === "succeeded",
        ),
      );
      assert.equal(
        facts.filter((fact) => fact.stepId && fact.state === "cancelled")
          .length,
        1,
      );
      assert.equal(calls.filter((call) => call.endsWith(":worker")).length, 1);
      const graphRecord = recovered.events.find(
        (e) => e.type === "workflow.graph",
      );
      assert(graphRecord && record(graphRecord.payload));
      assert.equal(graphRecord.payload.status, "interrupted");
      assert(
        !(await send({ ...scope, type: "run.start" })).ok,
        "an interrupted API attempt must not be resumed from its old approval",
      );
      assert.equal(calls.filter((call) => call.endsWith(":worker")).length, 1);
      return;
    }
    assert(graph);
    const invalid = scenario === "invalidUsage" || scenario === "forged";
    assert.equal((await graph).status, invalid ? "failed" : "completed");
    const page = await send({
      type: "session.replay",
      historySource: "corax",
      sessionId,
      lastSeq: 0,
    });
    assert(page.ok && "events" in page && Array.isArray(page.events));
    const facts = page.events.map((e) => e.payload).filter(isRunFact);
    const receipts = facts.filter((f) => f.apiResponse);
    if (scenario === "cold") {
      assert.equal(receipts.length, 1);
      assert.equal(receipts[0].stepId, "s0");
      assert.equal(receipts[0].model, "worker");
      assert.deepEqual(receipts[0].apiResponse, {
        callId: facts.find((f) => f.state === "bound" && f.stepId === "s0")
          ?.callId,
        receipt: {
          model: "reported",
          usage: { input: 8, output: 0, total: 8 },
        },
      });
    } else assert.equal(receipts.length, 0);
    if (invalid)
      assert(facts.some((f) => f.stepId === "s0" && f.state === "failed"));
    assert.deepEqual(calls.slice(1).sort(), [
      scenario !== "secondOnly"
        ? "first.example:worker"
        : "second.example:worker",
      "second.example:worker",
    ]);
    assert.equal(f.codex.turnStarts, 0);
  });

test("catalog capabilities and manual windows survive reopen and refresh but not credential replacement", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-meter-"));
  const { vault } = memoryVault();
  let chats = 0;
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith("/models"))
      return Response.json({
        data: [
          {
            id: "model-a",
            context_length: 1234,
            supports_stream_options: false,
          },
          { id: "model-b", max_output_tokens: 800 },
        ],
      });
    chats++;
    const body = JSON.parse(String(init?.body));
    assert.equal(body.stream, true);
    assert.equal(body.stream_options, undefined);
    return reply("ok");
  };
  const create = () =>
    new LegacyApiProviders(
      join(root, "history.sqlite"),
      vault,
      request,
      join(root, "settings.sqlite"),
    );
  let service = create();
  t.after(() => {
    service.close();
    rmSync(root, { recursive: true, force: true });
  });
  const cmd = connection("meter");
  assert((await service.command(cmd, () => false)).ok);
  const { id, meters } = service.settings().providers[0];
  assert.deepEqual(meters, {
    "model-a": { catalogWindow: 1234, includeUsage: false },
  });
  const set = {
    type,
    action: "window",
    model: "model-b",
    id,
    window: 4000,
  } as const;
  assert(isProviderCommand(set));
  assert(!isProviderCommand({ ...set, window: 0 }));
  assert(!isProviderCommand({ ...set, window: 1.5 }));
  assert((await service.command(set, () => false)).ok);
  service.close();
  service = create();
  assert(
    (await service.command({ type, action: "refresh", id }, () => false)).ok,
  );
  assert.equal(
    service.settings().providers[0].meters?.["model-b"].manualWindow,
    4000,
  );
  await service.respond(
    remoteRef(id, "model-a"),
    "ok",
    new AbortController().signal,
    () => {},
  );
  assert.equal(chats, 1);
  assert(
    (await service.command({ ...cmd, id, key: randomUUID() }, () => false)).ok,
  );
  assert.equal(service.settings().providers[0].meters?.["model-b"], undefined);
});

test("API reasoning is stored per model, preserved on refresh, and sent only when selected", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-provider-reasoning-"));
  const { vault } = memoryVault();
  const bodies: Record<string, unknown>[] = [];
  const request: typeof fetch = async (url, init) => {
    if (String(url).endsWith("/models"))
      return Response.json({
        data: [{ id: "reasoning-model" }, { id: "plain-model" }],
      });
    bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
    return reply("ok");
  };
  let service = new LegacyApiProviders(
    join(root, "history.sqlite"),
    vault,
    request,
    join(root, "settings.sqlite"),
  );
  t.after(() => {
    service.close();
    rmSync(root, { recursive: true, force: true });
  });
  const saved = await service.command(connection("reasoning"), () => false);
  assert(saved.ok && "providers" in saved && saved.providers);
  const id = saved.providers.providers[0].id;
  const configure = {
    type,
    action: "reasoning-efforts",
    id,
    model: "reasoning-model",
    capability: { efforts: ["low", "high"], defaultEffort: "high" },
  } as const;
  assert(isProviderCommand(configure));
  assert((await service.command(configure, () => false)).ok);
  const missing = await service.command(
    { ...configure, model: "missing-model" },
    () => false,
  );
  assert(!missing.ok && "error" in missing);
  assert.equal(missing.error.code, "model_not_available");
  service.close();
  service = new LegacyApiProviders(
    join(root, "history.sqlite"),
    vault,
    request,
    join(root, "settings.sqlite"),
  );
  assert(
    (await service.command({ type, action: "refresh", id }, () => false)).ok,
  );
  assert.deepEqual(
    service.settings().providers[0].reasoningEfforts?.["reasoning-model"],
    { efforts: ["low", "high"], defaultEffort: "high" },
  );
  await service.respond(
    remoteRef(id, "reasoning-model"),
    "answer",
    new AbortController().signal,
    undefined,
    "high",
  );
  await service.respond(
    remoteRef(id, "plain-model"),
    "answer",
    new AbortController().signal,
  );
  assert.equal(bodies[0].reasoning_effort, "high");
  assert.equal(Object.hasOwn(bodies[1], "reasoning_effort"), false);
});

test("guided import validates the selected sources, persists only those and verifies the native default", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-guided-"));
  const path = join(root, "settings.sqlite");
  const vault = memoryVault();
  const codex = {
    id: "codex" as const,
    name: "Codex",
    version: "0.177.4",
    executable: "/bin/codex",
    models: ["gpt-test"],
  };
  const claude = {
    ...codex,
    id: "claude-code" as const,
    name: "Claude Code",
    executable: "/bin/claude",
    models: ["claude-test"],
  };
  let candidates: import("@corax/protocol").LocalProviderInfo[] = [
    codex,
    claude,
  ];
  const open = () =>
    new Providers(undefined, vault.vault, fetch, path, async () => candidates);
  let service = open();
  t.after(() => {
    service.close();
    rmSync(root, { recursive: true, force: true });
  });
  const run = (command: ProviderCommand) =>
    service.command(command, () => true);
  const preview = async () => {
    const response = await run({ type, action: "discover-local" });
    assert.ok("providerDiscovery" in response && response.providerDiscovery);
    return {
      type,
      action: "import-local" as const,
      discoveryId: response.providerDiscovery.discoveryId,
    };
  };
  const first = await preview();
  for (const sources of [[], ["unknown"], ["codex", "codex"], ["codex", 42]])
    assert.equal(isProviderCommand({ ...first, sources }), false);
  assert.ok(isProviderCommand({ ...first, sources: ["codex"] }));
  assert.equal((await run({ ...first, sources: ["codex"] })).ok, true);
  assert.deepEqual(service.settings().localProviders, [codex]);
  const select = {
    type,
    action: "main" as const,
    main: "codex",
    nativeModel: "gpt-test",
  };
  assert.ok(isProviderCommand(select));
  assert.equal(
    isProviderCommand({
      ...select,
      main: remoteRef(randomUUID(), "remote-test"),
    }),
    false,
  );
  assert.equal((await run(select)).ok, true);
  assert.equal(
    (await run({ ...select, nativeModel: "claude-test" })).ok,
    false,
  );
  service.close();
  service = open();
  assert.equal(service.settings().nativeModel, "gpt-test");
  candidates = [claude];
  const second = await preview();
  assert.equal((await run({ ...second, sources: ["codex"] })).ok, false);
  assert.deepEqual(service.settings().localProviders, [codex]);
  assert.ok((await run({ ...second, sources: ["claude-code"] })).ok);
  assert.deepEqual(service.settings().localProviders, [codex, claude]);
  assert.ok((await run({ type, action: "main", main: "codex" })).ok);
  assert.equal(service.settings().nativeModel, undefined);
  assert.equal(vault.entries.size, 0);
});
