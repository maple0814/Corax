import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  copyFileSync,
  chmodSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileDigest } from "../../apps/runner/src/persistence/backup.ts";
import WebSocket from "ws";
import { isRunnerReady } from "@corax/protocol";
import {
  sendCommand,
  waitForMessage,
} from "../../apps/runner/test/fixtures/runner-server.ts";

export function oldRuntime(root) {
  const { node, runner, dir, adapter, log, sha256 } = buildOriginal(root);
  const calls = () => readFileSync(log, "utf8").split("\n").filter(Boolean);
  let launches = 0;
  async function boot(projectRoot, workspace, refuse) {
    const instanceId = `app-${randomBytes(16).toString("hex")}`;
    const token = randomBytes(24).toString("hex");
    const instance = join(projectRoot, ".corax", "instances", instanceId);
    const first = calls().length;
    let port, pid;
    const { child, closed, output, error } = startProcess({
      node,
      runner,
      dir,
      projectRoot,
      workspace,
      instanceId,
      token,
    });
    try {
      const ready = new Promise((resolve) => {
        child.stdout.on("data", () => {
          if (output().includes("\n")) resolve(true);
        });
      });
      const started = await Promise.race([ready, closed.then(() => false)]);
      assert.equal(started, !refuse);
      if (started) {
        const status = JSON.parse(output());
        assert(
          status.status === "runner_ready" &&
            status.instanceId === instanceId &&
            status.pid === child.pid &&
            status.coraxVersion === "0.9.0" &&
            status.port === 4310,
        );
        port = status.port;
        const assets = JSON.parse(
          readFileSync(join(instance, "manifest.json"), "utf8"),
        ).assets;
        const native = assets.find(
          (a) => a.expectedIdentity?.executable === adapter,
        );
        assert(native && native.expectedIdentity.parentPid === child.pid);
        pid = native.expectedIdentity.pid;
        assert(Number.isSafeInteger(pid) && pid > 1);
        await checkSessions(port, token, workspace);
      }
    } finally {
      child.stdin.end();
      const [code, signal] = await closed;
      assert.equal(signal, null);
      assert.equal(code, refuse ? 1 : 0);
      assert(!existsSync(instance));
      if (pid) assert.throws(() => process.kill(-pid, 0), { code: "ESRCH" });
      if (port)
        await assert.rejects(
          fetch(`http://127.0.0.1:${port}/health`, {
            signal: AbortSignal.timeout(1000),
          }),
          (e) => e.cause?.code === "ECONNREFUSED",
        );
    }
    if (refuse)
      assert(
        !output() &&
          error().trim() ===
            "Corax dev-isolated runner error: runner_start_failed",
      );
    else assert(!error());
    assert.deepEqual(
      calls().slice(first),
      refuse ? [] : ["initialize", "initialized"],
    );
    launches++;
  }
  return { boot, sha256, launches: () => launches };
}

function buildOriginal(root) {
  assert.equal(process.platform, "darwin");
  const lock = JSON.parse(
    readFileSync(join(root, "package-lock.json"), "utf8"),
  );
  for (const name of [
    "ws",
    "esbuild",
    "tsx",
    `@esbuild/darwin-${process.arch}`,
  ]) {
    const dir = resolve("node_modules", name);
    assert.equal(
      JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version,
      lock.packages[`node_modules/${name}`].version,
    );
    if (name === "ws" || name === "esbuild")
      symlinkSync(dir, join(root, "node_modules", name), "dir");
  }
  // Use the original entry point and build flags, never the working runner.
  execFileSync(
    process.execPath,
    ["--import", import.meta.resolve("tsx"), "scripts/build-runtime.ts"],
    {
      cwd: root,
      env: { PATH: "/usr/bin:/bin" },
      stdio: "pipe",
      timeout: 30000,
    },
  );
  const dir = join(root, "src-tauri", "target", "runtime");
  const meta = JSON.parse(readFileSync(join(dir, "runtime.json"), "utf8"));
  assert.equal(meta.version, "0.9.0");
  const node = join(dir, "node"),
    runner = join(dir, "runner.mjs");
  assert.equal(realpathSync(node), node);
  assert.equal(fileDigest(node), meta.node);
  assert.equal(fileDigest(runner), meta.runner);
  const adapter = join(dir, "codex"),
    log = join(dir, "startup.log");
  copyFileSync(new URL("./upgrade-native.mjs", import.meta.url), adapter);
  chmodSync(adapter, 0o700);
  writeFileSync(log, "", { flag: "wx", mode: 0o600 });
  return { node, runner, dir, adapter, log, sha256: meta.runner };
}

async function checkSessions(port, token, workspace) {
  const socket = new WebSocket(
    `ws://127.0.0.1:${port}/ws`,
    ["corax.v1", `corax.auth.${token}`],
    { origin: "tauri://localhost", handshakeTimeout: 3000 },
  );
  const closedSocket = once(socket, "close");
  try {
    await waitForMessage(socket, isRunnerReady);
    const { sessions } = await sendCommand({ socket }, "fixture-list", {
      type: "session.list",
    });
    assert.equal(sessions.length, 3);
    assert(sessions.every((s) => s.workspace === workspace));
    assert.deepEqual(sessions.map((s) => s.status).sort(), [
      "idle",
      "interrupted",
      "interrupted",
    ]);
  } finally {
    socket.terminate();
    await closedSocket;
  }
}

function startProcess({
  node,
  runner,
  dir,
  projectRoot,
  workspace,
  instanceId,
  token,
}) {
  const child = spawn(node, ["--disable-warning=ExperimentalWarning", runner], {
    cwd: projectRoot,
    env: { PATH: dir },
    stdio: "pipe",
    timeout: 15000,
  });
  const closed = once(child, "close");
  let error = "",
    out = "";
  child.stdout.on("data", (chunk) => {
    out += chunk;
  });
  child.stderr.on("data", (chunk) => {
    error += chunk;
  });
  child.stdin.on("error", () => {
    error = "input_error";
  });
  child.stdin.write(
    JSON.stringify({
      version: "0.9.0",
      protocolVersion: 1,
      projectRoot,
      workspace,
      instanceId,
      token,
    }) + "\n",
  );
  return { child, closed, output: () => out, error: () => error };
}
