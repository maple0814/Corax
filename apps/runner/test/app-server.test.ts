import assert from "node:assert/strict";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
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
  case "$line" in
    *'"method":"initialize"'*)
      if [ "$CORAX_APP_SERVER_TEST_MODE" = "initialize_error" ]; then
        printf '%s\\n' '{"jsonrpc":"2.0","id":1,"error":{"code":-32001,"message":"fake initialize rejected"}}'
      else
        printf '%s\\n' '{"jsonrpc":"2.0","id":1,"result":{"userAgent":"fake-codex"}}'
      fi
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
    await assert.rejects(server.start(), /ENOENT|not found/);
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
      /ENOENT/,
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
    await assert.rejects(server.start(), /exited \(17, no signal\)/);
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
