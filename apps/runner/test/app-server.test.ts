import assert from "node:assert/strict";
import {
  chmodSync,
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
import { createDevInstance } from "../src/isolation/manifest.js";
import { startRunnerServer } from "../src/server/index.js";

function makeFakeCodex(): { root: string; executable: string } {
  const root = mkdtempSync(join(tmpdir(), "corax-app-server-test-"));
  const executable = join(root, "fake-codex");
  const source = `#!/bin/sh
if [ "$CORAX_APP_SERVER_TEST_MODE" = "crash_before_initialize" ]; then
  exit 17
fi
while IFS= read -r line; do
  if [ -n "$CORAX_CAPTURE_PATH" ]; then
    printf '%s\\n' "$line" >> "$CORAX_CAPTURE_PATH"
  fi
  case "$line" in
    *'"method":"initialize"'*)
      if [ "$CORAX_APP_SERVER_TEST_MODE" = "timeout" ]; then
        continue
      elif [ "$CORAX_APP_SERVER_TEST_MODE" = "malformed" ]; then
        printf '%s\\n' '{broken'
      elif [ "$CORAX_APP_SERVER_TEST_MODE" = "collision" ]; then
        printf '%s\\n' '{"id":1,"method":"item/commandExecution/requestApproval","params":{}}'
        printf '%s\\n' '{"id":1,"result":{"userAgent":"codex/0.177.4"}}'
      elif [ "$CORAX_APP_SERVER_TEST_MODE" = "request" ]; then
        printf '%s\\n' '{"jsonrpc":"2.0","id":42,"method":"item/fileChange/requestApproval","params":{"threadId":"probe-thread","turnId":"probe-turn","itemId":"probe-item","startedAtMs":1}}'
        printf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{"userAgent":"codex/0.177.4"}}'
      elif [ "$CORAX_APP_SERVER_TEST_MODE" = "duplicate_request" ]; then
        printf '%s\\n' '{"jsonrpc":"2.0","id":42,"method":"item/fileChange/requestApproval","params":{"threadId":"probe-thread","turnId":"probe-turn","itemId":"probe-item","startedAtMs":1}}'
        printf '%s\\n' '{"jsonrpc":"2.0","id":42,"method":"item/fileChange/requestApproval","params":{"threadId":"probe-thread","turnId":"probe-turn","itemId":"probe-item","startedAtMs":1}}'
        printf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{"userAgent":"codex/0.177.4"}}'
      elif [ "$CORAX_APP_SERVER_TEST_MODE" = "auth" ]; then
        printf '%s\\n' '{"id":1,"error":{"code":401,"message":"unauthorized fixture-private-detail"}}'
      elif [ "$CORAX_APP_SERVER_TEST_MODE" = "initialize_error" ]; then
        printf '%s\\n' '{"jsonrpc":"2.0","id":1,"error":{"code":-32001,"message":"fake initialize rejected"}}'
      else
        printf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{"userAgent":"fake-codex"}}'
      fi
      ;;
    *'"method":"thread/start"'*)
      printf '%s\\n' '{"jsonrpc":"2.0","id":2,"result":{"thread":{"id":"fake-thread"}}}'
      ;;
    *'"method":"model/list"'*)
      printf '%s\\n' '{"jsonrpc":"2.0","id":2,"result":{"data":[{"id":"gpt-5-codex","model":"gpt-5-codex","displayName":"GPT-5 Codex","hidden":false,"supportedReasoningEfforts":[{"reasoningEffort":"medium"},{"reasoningEffort":"high"}],"defaultReasoningEffort":"medium"}]}}'
      ;;
    *'"method":"initialized"'*)
      if [ "$CORAX_APP_SERVER_TEST_MODE" = "crash_after_initialize" ]; then
        exit 23
      fi
      ;;
  esac
done
`;
  writeFileSync(executable, source, { mode: 0o700 });
  chmodSync(executable, 0o700);
  return { root, executable };
}

function makeServer(executable: string, mode: string): CodexAppServer {
  return new CodexAppServer({
    cwd: tmpdir(),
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
    const server = makeServer(join(root, "missing-codex"), "unused");
    await assert.rejects(server.start(), /codex_not_found/);
    assert.equal(server.isRunning, false);
    assert.equal(await server.stop(), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("Runner startup with a missing Codex executable removes its registered instance", async () => {
  const root = mkdtempSync(join(tmpdir(), "corax-runner-spawn-failure-"));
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
    const server = makeServer(fake.executable, "initialize_error");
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

test("reports a crash before initialize and confirms the child is gone", async () => {
  const fake = makeFakeCodex();
  try {
    const server = makeServer(fake.executable, "crash_before_initialize");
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
    const server = makeServer(fake.executable, "crash_after_initialize");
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

test("decodes the bounded Codex model catalog without exposing raw provider fields", async () => {
  const fake = makeFakeCodex();
  try {
    const server = makeServer(fake.executable, "success");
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

for (const [mode, code] of [
  ["timeout", "codex_timeout"],
  ["malformed", "codex_protocol_error"],
  ["auth", "codex_auth_required"],
  ["initialize_error", "codex_initialize_failed"],
  ["crash_before_initialize", "codex_process_exited"],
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
      requestTimeoutMs: 500,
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
