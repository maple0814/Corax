import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { CodexAppServer, CodexRpcError } from "../src/codex/app-server.js";
import { codexProfile, dataDomain } from "../src/codex/profile.js";
import { createDevInstance } from "../src/isolation/manifest.js";
import { startRunnerServer } from "../src/server/index.js";

function makeFakeCodex(): { root: string; executable: string } {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-app-server-test-")),
  );
  // The adapter supplies "app-server" as argv[1]. Use Node as the native
  // executable so the same stdio contract runs without /bin/sh on Windows.
  copyFileSync(
    new URL("./fixtures/codex-stdio.mjs", import.meta.url),
    join(root, "app-server"),
  );
  writeFileSync(join(root, "package.json"), JSON.stringify({ type: "module" }));
  return { root, executable: process.execPath };
}

function makeServer(
  { root, executable }: ReturnType<typeof makeFakeCodex>,
  mode: string,
): CodexAppServer {
  return new CodexAppServer({
    cwd: root,
    executable,
    env: {
      PATH: process.env.PATH,
      CORAX_APP_SERVER_TEST_MODE: mode,
    },
  });
}

test("reports a missing executable without claiming a live app-server child", async () => {
  const root = mkdtempSync(join(tmpdir(), "corax-app-server-missing-"));
  try {
    const server = makeServer(
      { root, executable: join(root, "missing-codex") },
      "unused",
    );
    await assert.rejects(server.start(), /codex_not_found/);
    assert.equal(server.isRunning, false);
    assert.equal(await server.stop(), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Runner startup with a missing Codex executable removes its registered instance", async () => {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-runner-spawn-failure-")),
  );
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  const instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: "0.1.0",
    instanceId: "dev-runner-spawn-failure",
  });
  const codex = new CodexAppServer({
    cwd: workspace,
    executable: join(root, "missing-codex"),
    env: { PATH: process.env.PATH },
  });

  try {
    await assert.rejects(
      startRunnerServer({ instance, workspace, requestedPort: 0, codex }),
      /codex_not_found/,
    );
    assert.equal(codex.isRunning, false);
    assert.equal(existsSync(instance.manifest.instanceDir), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("reports an initialize RPC rejection and stops the spawned app-server", async () => {
  const fake = makeFakeCodex();
  try {
    const server = makeServer(fake, "initialize_error");
    await assert.rejects(
      server.start(),
      (error: unknown) =>
        error instanceof CodexRpcError &&
        error.method === "initialize" &&
        error.rpcCode === -32001,
    );
    assert.equal(server.isRunning, false);
    assert.equal(await server.stop(), true);
  } finally {
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("an unconfirmed stop cannot hide the original initialize rejection", async () => {
  const fake = makeFakeCodex();
  const server = makeServer(fake, "initialize_error");
  const stop = server.stop.bind(server);
  server.stop = async () => {
    await stop();
    throw new Error("unconfirmed stop");
  };
  try {
    await assert.rejects(
      server.start(),
      (error: unknown) =>
        error instanceof CodexRpcError &&
        error.method === "initialize" &&
        error.rpcCode === -32001,
    );
    assert.equal(server.isRunning, false);
  } finally {
    await stop();
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("reports a crash before initialize and confirms the child is gone", async () => {
  const fake = makeFakeCodex();
  try {
    const server = makeServer(fake, "crash_before_initialize");
    await assert.rejects(server.start(), /codex_process_exited/);
    assert.equal(server.isRunning, false);
    assert.equal(await server.stop(), true);
  } finally {
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("reports a non-zero exit after initialize", async () => {
  const fake = makeFakeCodex();
  try {
    const server = makeServer(fake, "crash_after_initialize");
    const exit = new Promise<{
      code: number | null;
      signal: NodeJS.Signals | null;
    }>((resolve) => {
      server.once("exit", resolve);
    });
    await server.start();
    const result = await exit;
    assert.equal(result.code, 23);
    assert.equal(server.isRunning, false);
    assert.equal(await server.stop(), true);
  } finally {
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("sends an explicit read-only workspace policy to Codex thread/start", async () => {
  const fake = makeFakeCodex();
  const capturePath = join(fake.root, "requests.jsonl");
  try {
    const server = new CodexAppServer({
      cwd: fake.root,
      executable: fake.executable,
      env: {
        PATH: process.env.PATH,
        CORAX_APP_SERVER_TEST_MODE: "success",
        CORAX_CAPTURE_PATH: capturePath,
      },
    });
    await server.start();
    await server.startThread(fake.root);
    assert.equal(await server.stop(), true);

    const requests = readFileSync(capturePath, "utf8")
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as {
            method?: string;
            params?: Record<string, unknown>;
          },
      );
    const startThread = requests.find(
      (request) => request.method === "thread/start",
    );
    assert.deepEqual(startThread?.params, {
      cwd: realpathSync(fake.root),
      ephemeral: true,
      approvalPolicy: "on-request",
      sandbox: "read-only",
    });
  } finally {
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("a Corax Codex carrier is a persistent user thread without enabling native history RPCs", async () => {
  const fake = makeFakeCodex();
  const capturePath = join(fake.root, "requests.jsonl");
  try {
    const server = new CodexAppServer({
      cwd: fake.root,
      executable: fake.executable,
      nativeHistory: false,
      env: {
        PATH: process.env.PATH,
        CORAX_APP_SERVER_TEST_MODE: "persistent",
        CORAX_CAPTURE_PATH: capturePath,
      },
    });
    await server.start();
    const { id } = await server.startThread(fake.root, false, "user");
    assert.equal(id, "fake-thread");
    assert.equal(server.history, undefined);
    assert.equal(await server.stop(), true);

    const requests = readFileSync(capturePath, "utf8")
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as {
            method?: string;
            params?: Record<string, unknown>;
          },
      );
    const startThread = requests.find(
      (request) => request.method === "thread/start",
    );
    assert.deepEqual(startThread?.params, {
      cwd: realpathSync(fake.root),
      ephemeral: false,
      threadSource: "user",
      approvalPolicy: "on-request",
      sandbox: "read-only",
    });
    assert.deepEqual(
      requests
        .filter((request) => request.method?.startsWith("thread/"))
        .map((request) => request.method),
      ["thread/start"],
    );
  } finally {
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("explicitly non-temporary legacy threads remain ephemeral without native history", async () => {
  const fake = makeFakeCodex();
  const capturePath = join(fake.root, "requests.jsonl");
  try {
    const server = new CodexAppServer({
      cwd: fake.root,
      executable: fake.executable,
      nativeHistory: false,
      env: {
        PATH: process.env.PATH,
        CORAX_APP_SERVER_TEST_MODE: "success",
        CORAX_CAPTURE_PATH: capturePath,
      },
    });
    await server.start();
    await server.startThread(fake.root, false);
    assert.equal(await server.stop(), true);

    const requests = readFileSync(capturePath, "utf8")
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as {
            method?: string;
            params?: Record<string, unknown>;
          },
      );
    const startThread = requests.find(
      (request) => request.method === "thread/start",
    );
    assert.equal(startThread?.params?.ephemeral, true);
    assert.equal(startThread?.params?.threadSource, undefined);
  } finally {
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("proposal registration stays on the opted-in temporary thread, never persistent or unverified threads", async () => {
  for (const mode of ["persistent", "unverified", "temporary"]) {
    const fake = makeFakeCodex();
    const capture = join(fake.root, "requests.jsonl");
    const owner = "codex:" + "a".repeat(32);
    let domain = owner;
    class SyntheticDomain extends CodexAppServer {
      protected override resolveDomain() {
        return domain;
      }
    }
    const server = new SyntheticDomain({
      cwd: fake.root,
      executable: fake.executable,
      nativeHistory: mode === "persistent",
      temporaryAnalysisTool: true,
      env: { CORAX_CAPTURE_PATH: capture, CORAX_APP_SERVER_TEST_MODE: mode },
    });
    try {
      await server.start();
      if (mode === "unverified") domain = "codex:unknown";
      const enabled = mode === "temporary" && process.platform === "darwin";
      assert.equal(server.analysisTool, enabled);
      const { id } = await server.startThread(fake.root);
      const messages = readFileSync(capture, "utf8")
        .trim()
        .split("\n")
        .map(
          (line) =>
            JSON.parse(line) as {
              method: string;
              params: Record<string, unknown>;
            },
        );
      const requests = messages.filter((m) => m.method === "thread/start");
      assert.equal(requests.length, 1);
      const params = requests[0].params;
      const expected = {
        cwd: fake.root,
        ephemeral: mode !== "persistent",
        approvalPolicy: "on-request",
        sandbox: "read-only",
      };
      if (enabled) {
        const { dynamicTools, config, ...base } = params;
        assert.deepEqual(base, expected);
        assert(Array.isArray(dynamicTools) && dynamicTools.length === 1);
        assert.equal(dynamicTools[0].name, "corax_propose_analysis");
        assert.deepEqual(config, {
          features: {
            shell_tool: false,
            apps: false,
            plugins: false,
            skip_host_skill_discovery: true,
            skill_mcp_dependency_install: false,
            multi_agent: false,
          },
          mcp_servers: {},
          web_search: "disabled",
          project_doc_max_bytes: 0,
        });
      } else assert.deepEqual(params, expected);
      domain = "codex:unknown";
      assert(!server.hasAnalysisTool(id));
      domain = owner;
      assert.equal(server.hasAnalysisTool(id), enabled);
      assert(!server.hasAnalysisTool("other"));
    } finally {
      await server.stop();
      rmSync(fake.root, { recursive: true, force: true });
    }
    assert(!server.analysisTool);
  }
});

test("history lookup restricts thread/list to one app-server ID and checks ownership", async () => {
  const fake = makeFakeCodex();
  const server = makeServer(fake, "success");
  try {
    await server.start();
    const owns = (id: string) => server.matchesThreadWorkspace(id, fake.root);
    assert.equal(await owns("matched"), true);
    assert.equal(await owns("ephemeral"), true);
    assert.equal(await owns("outside"), false);
    assert.equal(
      await server.matchesThreadWorkspace("relative", process.cwd()),
      false,
    );
    assert.equal(await owns("wrong-id"), false);
    await assert.rejects(owns("more"), /codex_protocol_error/);
  } finally {
    await server.stop();
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("a running server cannot adopt a different data directory or reuse a cached history port", async () => {
  const fake = makeFakeCodex();
  const capture = join(fake.root, "captured");
  let directory = fake.root;
  class SyntheticDomain extends CodexAppServer {
    protected override resolveDomain() {
      return dataDomain({ CODEX_HOME: directory });
    }
  }
  const server = new SyntheticDomain({
    cwd: fake.root,
    executable: fake.executable,
    nativeHistory: true,
    env: { CORAX_CAPTURE_PATH: capture },
  });
  try {
    await server.start();
    const history = server.history;
    assert(history && codexProfile(server).capabilities.includes("resume"));
    directory = join(fake.root, "redirected");
    mkdirSync(directory);
    const profile = codexProfile(server);
    assert.equal(profile.instanceId, "codex:unknown");
    for (const key of ["reporter", "history", "resume"] as const)
      assert(!profile.capabilities.includes(key));
    assert.equal(server.history, undefined);
    await assert.rejects(history.list(), /binding_changed/);
    await assert.rejects(history.read("original"), /binding_changed/);
    await assert.rejects(history.resume("original"), /binding_changed/);
    assert.doesNotMatch(readFileSync(capture, "utf8"), /thread\//);
  } finally {
    await server.stop();
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("decodes the bounded Codex model catalog without exposing raw provider fields", async () => {
  const fake = makeFakeCodex();
  try {
    const server = makeServer(fake, "success");
    await server.start();
    assert.deepEqual(await server.listModels(), [
      {
        id: "gpt-5-codex",
        name: "GPT-5 Codex",
        efforts: ["medium", "high"],
        defaultEffort: "medium",
        isDefault: false,
      },
    ]);
    assert.equal(await server.stop(), true);
  } finally {
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("speed is a turn-only override for Fast and Standard, including an omitted follow-up", async () => {
  const fake = makeFakeCodex();
  const capture = join(fake.root, "requests.jsonl");
  const server = new CodexAppServer({
    cwd: fake.root,
    executable: fake.executable,
    env: { PATH: process.env.PATH, CORAX_CAPTURE_PATH: capture },
  });
  try {
    await server.start();
    const thread = await server.startThread(fake.root);
    await server.startTurn(
      thread.id,
      "fast",
      { id: "fixture", effort: "high", serviceTier: "priority" },
      server.nativePlan ? "plan" : undefined,
    );
    await server.startTurn(thread.id, "standard", {
      id: "fixture",
      effort: "low",
      serviceTier: "default",
    });
    await server.startTurn(thread.id, "follow");
    const requests = readFileSync(capture, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert(requests.every((r) => !("serviceTier" in r.params)));
    assert(
      requests
        .filter((r) => r.method !== "turn/start")
        .every((r) => !("serviceTierForTurn" in r.params)),
    );
    const turns = requests
      .filter((r) => r.method === "turn/start")
      .map((r) => r.params);
    assert.deepEqual(
      turns.map((t) => t.serviceTierForTurn),
      ["priority", "default", undefined],
    );
    assert.equal(
      turns[0].effort ?? turns[0].collaborationMode?.settings.reasoning_effort,
      "high",
    );
    assert.equal(
      turns[1].effort ?? turns[1].collaborationMode?.settings.reasoning_effort,
      "low",
    );
  } finally {
    await server.stop();
    rmSync(fake.root, { recursive: true, force: true });
  }
});

for (const mode of ["mode_error", "duplicate_mode"]) {
  test(`${mode} does not advertise or dispatch native compact`, async () => {
    const fake = makeFakeCodex();
    const capture = join(fake.root, "requests.jsonl");
    const server = new CodexAppServer({
      cwd: fake.root,
      executable: fake.executable,
      env: {
        PATH: process.env.PATH,
        CORAX_APP_SERVER_TEST_MODE: mode,
        CORAX_CAPTURE_PATH: capture,
      },
    });
    try {
      await server.start();
      assert(!codexProfile(server).capabilities.includes("compact"));
      const { id } = await server.startThread(fake.root);
      await assert.rejects(
        server.startCompact(id),
        (error: unknown) =>
          error instanceof Error && error.message === "capability_unavailable",
      );
      const requests = readFileSync(capture, "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as { method?: string });
      assert(
        !requests.some((request) => request.method === "thread/compact/start"),
      );
    } finally {
      await server.stop();
      rmSync(fake.root, { recursive: true, force: true });
    }
  });
}

for (const [mode, code] of [
  ["timeout", "codex_timeout"],
  ["malformed", "codex_protocol_error"],
  ["auth", "codex_auth_required"],
  ["initialize_error", "codex_initialize_failed"],
  ["crash_before_initialize", "codex_process_exited"],
  ...(process.platform === "darwin"
    ? [["crash_during_modes", "codex_process_exited"]]
    : []),
]) {
  test(`isolates ${mode} during initialization and removes Runner assets`, async () => {
    const fake = makeFakeCodex();
    const instance = createDevInstance({
      projectRoot: fake.root,
      workspace: fake.root,
      coraxVersion: "0.1.0",
    });
    const codex = new CodexAppServer({
      cwd: fake.root,
      executable: fake.executable,
      env: { PATH: process.env.PATH, CORAX_APP_SERVER_TEST_MODE: mode },
      requestTimeoutMs: mode === "timeout" ? 500 : 3000,
    });
    try {
      await assert.rejects(
        startRunnerServer({
          instance,
          workspace: fake.root,
          codex,
          requestedPort: 0,
        }),
        (error: unknown) => error instanceof Error && error.message === code,
      );
      assert.equal(codex.isRunning, false);
      assert.equal(existsSync(instance.manifest.instanceDir), false);
    } finally {
      await codex.stop();
      rmSync(fake.root, { recursive: true, force: true });
    }
  });
}

test("server request with a colliding ID is rejected without accepting an approval", async () => {
  const fake = makeFakeCodex();
  const capture = join(fake.root, "capture");
  const codex = new CodexAppServer({
    cwd: fake.root,
    executable: fake.executable,
    env: {
      PATH: process.env.PATH,
      CORAX_APP_SERVER_TEST_MODE: "collision",
      CORAX_CAPTURE_PATH: capture,
    },
  });
  try {
    await codex.start();
    await codex.startThread(fake.root);
    assert.equal(codex.identity?.version, "0.177.4");
    assert.match(readFileSync(capture, "utf8"), /"error":\{"code":-32601/);
  } finally {
    await codex.stop();
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("preserves a server request method, params, and ID for the matching response", async () => {
  const fake = makeFakeCodex();
  const codex = new CodexAppServer({
    cwd: fake.root,
    executable: fake.executable,
    env: { PATH: process.env.PATH, CORAX_APP_SERVER_TEST_MODE: "request" },
  });
  let request:
    | { id: number | string; method: string; params: Record<string, unknown> }
    | undefined;
  codex.on("request", (value) => {
    request = value;
    codex.respondToServerRequest(value.id, { decision: "decline" });
  });
  try {
    await codex.start();
    await codex.startThread(fake.root);
    assert.deepEqual(request, {
      id: 42,
      method: "item/fileChange/requestApproval",
      params: {
        threadId: "probe-thread",
        turnId: "probe-turn",
        itemId: "probe-item",
        startedAtMs: 1,
      },
    });
  } finally {
    await codex.stop();
    rmSync(fake.root, { recursive: true, force: true });
  }
});

test("rejects a duplicate unresolved server request ID without emitting it twice", async () => {
  const fake = makeFakeCodex();
  const capture = join(fake.root, "capture");
  const codex = new CodexAppServer({
    cwd: fake.root,
    executable: fake.executable,
    env: {
      PATH: process.env.PATH,
      CORAX_APP_SERVER_TEST_MODE: "duplicate_request",
      CORAX_CAPTURE_PATH: capture,
    },
  });
  let requests = 0;
  codex.on("request", () => {
    requests += 1;
  });
  try {
    await codex.start();
    assert.equal(requests, 1);
  } finally {
    await codex.stop();
    rmSync(fake.root, { recursive: true, force: true });
  }
});
