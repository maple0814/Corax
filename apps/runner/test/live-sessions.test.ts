import { grokRequest, validateGrokEvent } from "../src/grok/relay.js";
import { sessionModels } from "../src/acp/session-info.js";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  realpathSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  isCoraxCommand,
  isProviderDiscovery,
  remoteRef,
} from "@corax/protocol";
import { LiveSessions } from "../src/providers/live-sessions.js";
import { sessionGateway } from "../src/claude/gateway.js";
import { matchesInitialize } from "../src/acp/client.js";
import { approvedTree } from "../src/workbench/approved-tree.js";
import { admit, revise, reviewPlan } from "../src/domain/plan/admission.js";

test("session affinity, single-use continuation, expiration, busy protection and oldest idle eviction", async () => {
  let time = 0;
  const pool = new LiveSessions<string, string>(2, 60000, () => time);
  const opened: string[] = [],
    closed: string[] = [];
  let unblock: () => void = () => {};
  const hold = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  const run = (id: string, turnId: string, generation?: string) =>
    pool.run(
      { sessionId: id, turnId, identity: id, generation },
      async () => {
        opened.push(id);
        return {
          alive: () => true,
          async send(value) {
            if (value === "wait") await hold;
            return value;
          },
          async close() {
            closed.push(id);
          },
        };
      },
      turnId,
    );
  await run("a", "1");
  assert.deepEqual(pool.status("a"), { held: true, blocked: false });
  const generation = pool.lookup("a", "a", "1");
  assert.ok(generation);
  assert.equal(pool.lookup("a", "a", "wrong"), undefined);
  assert.equal(pool.lookup("a", "b", "1"), undefined);
  assert.deepEqual(pool.resource("a", "codex"), {
    kind: "codex",
    generation,
    startedAt: 0,
    state: "idle",
    expiresAt: 60000,
  });
  await run("a", "2", generation);
  await assert.rejects(pool.releaseIdle("a", generation), /binding_changed/);
  await assert.rejects(run("a", "3", generation), /binding_changed/);
  time++;
  const pending = run("b", "wait");
  await new Promise((resolve) => setImmediate(resolve));
  const task = pool.resource("b", "claude-code");
  assert.equal(task?.state, "running");
  await assert.rejects(
    pool.releaseIdle("b", task.generation),
    /binding_changed/,
  );
  await assert.rejects(pool.release("b"), /provider_busy/);
  await run("c", "1");
  assert.deepEqual(opened, ["a", "b", "c"]);
  assert.deepEqual(closed, ["a"]);
  assert.deepEqual(pool.status("a"), { held: false, blocked: false });
  time += 60001;
  assert.equal(pool.lookup("c", "c", "1"), undefined);
  unblock();
  await pending;
  await pool.releaseIdle("b", task.generation);
  assert.equal(pool.resource("b", "claude-code"), undefined);
  await pool.drain();
  assert.deepEqual(closed.sort(), ["a", "b", "c"]);
  await assert.rejects(run("a", "4"), /provider_busy/);
});
test("unconfirmed cleanup remains visible at shutdown", async () => {
  const pool = new LiveSessions<string, string>();
  await pool.run(
    { identity: "A", sessionId: "1", turnId: "t" },
    async () => ({
      alive: () => true,
      async send(x) {
        return x;
      },
      async close() {
        throw Error("failed");
      },
    }),
    "hello",
  );
  await assert.rejects(pool.drain(), /runner_shutdown_incomplete/);
  assert.deepEqual(pool.status("1"), { held: false, blocked: true });
  assert.deepEqual(pool.status("2"), { held: false, blocked: false });
});
test("closed and stale HTTP turns never forward, original user text is preserved", async (t) => {
  const gateway = await sessionGateway("messages");
  t.after(() => gateway.close());
  const first = "[corax-turn:" + randomUUID() + "]",
    second = "[corax-turn:" + randomUUID() + "]";
  const bodies: string[] = [];
  const binding = {
    base: "https://fixture.test/v1",
    model: "model",
    key: randomUUID(),
    check: () => {},
    activeSignal: new AbortController().signal,
    request: async (_: unknown, options?: RequestInit) => {
      bodies.push(String(options?.body));
      return new Response(null, { status: 400 });
    },
  };
  const send = async (marker: string) => {
    const result = await fetch(gateway.base + "/v1/messages", {
      method: "POST",
      headers: { "x-api-key": gateway.token },
      body: JSON.stringify({
        model: "model",
        stream: true,
        messages: [{ role: "user", content: marker + "\nhello" }],
      }),
    });
    await result.text();
  };
  const a = gateway.activate(binding, first);
  a.end();
  await send(first);
  const b = gateway.activate(binding, second);
  await send(first);
  assert.equal(bodies.length, 0);
  await send(second);
  assert.equal(bodies.length, 1);
  assert.equal(JSON.parse(bodies[0]).messages[0].content, "hello");
  b.end();
});
test("separate ACP identities, strict runtime discovery, and optional continuation decoding", () => {
  const info = {
    protocolVersion: 1,
    agentInfo: { name: "Antigravity ACP Server", version: "1.6.7" },
  };
  assert.ok(matchesInitialize(info, "antigravity", "1.6.7"));
  assert.ok(!matchesInitialize(info, "gemini", "1.6.7"));
  assert.ok(!matchesInitialize(info, "antigravity", "1.6.6"));
  assert.ok(
    !matchesInitialize({ protocolVersion: 1 }, "grok-build", "1.0.112"),
  );
  const model = { modelId: "grok-4.6" };
  const models = { availableModels: [model], currentModelId: model.modelId };
  assert.deepEqual(sessionModels({ models }), {
    current: model.modelId,
    count: 1,
  });
  assert.equal(
    sessionModels({ models: { ...models, availableModels: [model, model] } }),
    undefined,
  );
  assert.equal(
    sessionModels({ models: { ...models, currentModelId: "grok-4.5" } }),
    undefined,
  );
  assert.equal(
    sessionModels({
      models,
      modes: { availableModes: [], currentModeId: "unknown" },
    }),
    undefined,
  );
  const acp = {
    runtime: "grok-build",
    status: "initialized",
    version: "1.0.112",
  };
  const preview = { discoveryId: randomUUID(), candidates: [], acp: [acp] };
  assert.ok(isProviderDiscovery(preview));
  const session = { ...acp, status: "session", modelCount: 2 };
  assert.ok(isProviderDiscovery({ ...preview, acp: [session] }));
  for (const modelCount of [0, -1, 129, "2", 1.5])
    assert.ok(
      !isProviderDiscovery({ ...preview, acp: [{ ...session, modelCount }] }),
    );
  assert.ok(!isProviderDiscovery({ ...preview, acp: [acp, acp] }));
  const cmd = {
    type: "agent.handoff",
    sessionId: randomUUID(),
    target: remoteRef(randomUUID(), "gpt-5.4", "codex"),
    historySource: "corax",
    continuation: {
      mode: "approval-required",
      instanceId: "codex-relay:" + "a".repeat(32),
    },
  };
  assert.ok(isCoraxCommand(cmd));
  assert.ok(!isCoraxCommand({ ...cmd, target: "codex" }));
  assert.ok(!isCoraxCommand({ ...cmd, extra: 1 }));
});
test("independent linked checkouts retain changes and reject a reviewed revision after HEAD drift", (t) => {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), "corax-linked-")));
  t.after(() =>
    rmSync(parent, { recursive: true, force: true, maxRetries: 6 }),
  );
  const git = (cwd: string, ...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=Tester",
        "-c",
        "user.email=test@example.invalid",
        ...args,
      ],
      { cwd, stdio: "pipe", windowsHide: true },
    );
  git(parent, "init", "-b", "main", "repo");
  const root = join(parent, "repo");
  writeFileSync(join(root, "file.txt"), "base");
  git(root, "add", "file.txt");
  git(root, "commit", "-m", "base");
  writeFileSync(join(root, "file.txt"), "local");
  const a = join(parent, "a"),
    b = join(parent, "b");
  git(root, "worktree", "add", "-b", "alpha", a, "HEAD");
  git(root, "worktree", "add", "-b", "beta", b, "HEAD");
  const scope = () => ({
    sessionId: "session",
    workspace: a,
    profiles: [
      {
        id: "custom",
        provider: "station",
        model: "demo",
        harness: "api",
        capabilities: ["read" as const],
        concurrency: 1,
        worktree: approvedTree(a),
      },
    ],
  });
  const draft = {
    summary: "Read",
    risks: [],
    steps: [
      {
        stepId: "s1",
        title: "Read",
        description: "Inspect",
        dependsOn: [],
        executorProfileId: "custom",
        allowedCapabilities: ["read"],
        workspaceScope: ["file.txt"],
        expectedArtifacts: [],
        acceptanceCriteria: ["Check"],
        timeout: 20,
        retryPolicy: { maxRetries: 0 },
      },
    ],
  };
  const revision = revise(draft, scope(), "planner");
  const review = reviewPlan(
    { revision },
    scope(),
    revision.revisionId,
    revision.hash,
    "approved",
  );
  const original = approvedTree(b);
  assert.ok(original);
  assert.equal(original.repository, revision.worktree?.repository);
  assert.equal(revision.worktree?.branch, "alpha");
  assert.equal(original.branch, "beta");
  assert.equal(original.head, revision.worktree?.head);
  assert.notEqual(original.identity, revision.worktree?.identity);
  assert.throws(
    () =>
      admit({ revision: { ...revision, worktree: original }, review }, scope()),
    /plan_hash_mismatch/,
  );
  admit({ revision, review }, scope());
  git(a, "commit", "--allow-empty", "-m", "advance");
  assert.throws(
    () => admit({ revision, review }, scope()),
    /plan_hash_mismatch/,
  );
  assert.deepEqual(approvedTree(b), original);
  assert.equal(readFileSync(join(root, "file.txt"), "utf8"), "local");
});

test("Grok only forwards the active interactive request and its approved tool type", () => {
  const write = { name: "write", type: "function" };
  const other = { name: "session_title", type: "function" };
  const body = { model: "grok-4.6", tools: [write, other] };
  assert.deepEqual(JSON.parse(grokRequest(body)), {
    ...body,
    tools: [write],
    store: false,
  });
  for (const tools of [[write, write], [other], undefined])
    assert.throws(() => grokRequest({ ...body, tools }));
  assert.throws(() => grokRequest({ ...body, model: "grok-4.5" }));
  const item = { type: "function_call", name: "run_terminal_command" };
  assert.throws(() =>
    validateGrokEvent({ type: "response.output_item.added", item }),
  );
  assert.throws(() =>
    validateGrokEvent({
      type: "response.completed",
      response: { output: [item] },
    }),
  );
  assert.throws(() => validateGrokEvent({ type: "response.unknown" }));
});
