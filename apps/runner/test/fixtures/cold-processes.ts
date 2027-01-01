import { createConnection } from "node:net";
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { finished } from "node:stream/promises";
import WebSocket from "ws";
import {
  isCoraxCommandResultEnvelope,
  isRunnerReady,
  record,
  type CoraxCommand,
} from "@corax/protocol";
import { CORAX_VERSION, projectRoot } from "../../src/config/index.js";
import { cleanupDevInstance } from "../../src/isolation/cleanup.js";
import {
  createDevInstance,
  registerAsset,
  retainFailure,
  updateAsset,
} from "../../src/isolation/manifest.js";
import {
  workspaceDatabasePath,
  legacyWorkspaceDatabasePath,
  providerDatabasePath,
} from "../../src/persistence/session-repository.js";
import { sendCommand, waitForMessage } from "./runner-server.js";
import { service } from "./payment-files.js";

type Stage =
  | "seed"
  | "foreign"
  | "diverged"
  | "resume"
  | "reopen"
  | "local-seed"
  | "local-foreign"
  | "local-resume"
  | "local-reopen";
function identity(path: string) {
  const { dev, ino } = lstatSync(path);
  assert.equal(realpathSync(path), path);
  return { device: dev, inode: ino };
}
export function coldProcesses(local = false, providers?: "same-name") {
  const id = `dev-cold-${randomUUID()}`;
  const base = realpathSync(projectRoot());
  const root = join(base, ".corax", "dev", id);
  const workspace = join(root, "workspace");
  let outer = createDevInstance({
    projectRoot: base,
    workspace,
    coraxVersion: CORAX_VERSION,
    instanceId: id,
  });
  const plan = (name: string, assetType: string, locator: string) => {
    const assetId = `${id}:${name}`;
    outer = registerAsset(outer, {
      assetId,
      assetType,
      locator,
      scope: "app",
      owner: "corax_owned",
      createdBy: `corax/${CORAX_VERSION}`,
      createdAt: new Date().toISOString(),
      creationIntentId: assetId,
      dependencies: [`${id}:instance-dir`],
      userData: false,
      secretBearing: false,
      status: "planned",
      cleanupPolicy: "verify_cold_fixture_before_removal",
    });
    return assetId;
  };
  const owned = plan("fixture", "synthetic_test_data", root);
  const directory = plan("workspace", "temporary_directory", workspace);
  mkdirSync(workspace, { mode: 0o700 });
  const cwd = identity(workspace),
    baseIdentity = identity(root);
  outer = updateAsset(outer, directory, {
    status: "created",
    expectedIdentity: cwd,
  });
  // Node consumes the literal `app-server` argument as its entry point. This
  // also works where script files cannot be spawned as native executables.
  const executable = join(workspace, "app-server");
  writeFileSync(
    executable,
    readFileSync(
      new URL(
        local ? "./local-cold-native.mjs" : "./cold-native.mjs",
        import.meta.url,
      ),
    ),
    { mode: 0o600, flag: "wx" },
  );
  writeFileSync(join(workspace, "package.json"), '{"type":"module"}', {
    mode: 0o600,
    flag: "wx",
  });
  if (providers === "same-name")
    writeFileSync(join(workspace, "service.mjs"), service(false), {
      mode: 0o600,
      flag: "wx",
    });
  outer = updateAsset(outer, owned, {
    status: "created",
    expectedIdentity: baseIdentity,
  });
  const calls = () =>
    readFileSync(join(root, "calls.jsonl"), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as unknown);
  const pids = new Set<number>();
  let stopped = true;
  async function boot(stage: Stage, run: (socket: WebSocket) => Promise<void>) {
    assert(stopped);
    assert.equal(stage.startsWith("local-"), local);
    stopped = false;
    const proc = plan(stage, "runner_process", "test:cold-runner");
    const child = fork(
      new URL("./cold-runner.ts", import.meta.url),
      providers ? [id, stage, providers] : [id, stage],
      {
        execArgv: ["--disable-warning=ExperimentalWarning", "--import", "tsx"],
        env: {},
        silent: true,
        timeout: 15000,
      },
    );
    // Disconnecting the IPC channel is the shutdown signal. Observe the
    // actual process exit and both output pipes independently of IPC close.
    const exited = once(child, "exit");
    const pipes = [child.stdout!, child.stderr!].map((s) =>
      finished(s, { cleanup: true }),
    );
    let port: number | undefined,
      nativePid: number | undefined,
      socket: WebSocket | undefined;
    let output = false;
    child.stdout!.on("data", () => {
      output = true;
    });
    child.stderr!.on("data", () => {
      output = true;
    });
    try {
      assert(child.pid && !pids.has(child.pid));
      pids.add(child.pid);
      outer = updateAsset(outer, proc, {
        status: "created",
        expectedIdentity: { pid: child.pid, parentPid: process.pid },
      });
      const [m] = await Promise.race([
        once(child, "message", { signal: AbortSignal.timeout(8000) }),
        exited,
      ]);
      assert(
        record(m) &&
          typeof m.port === "number" &&
          Number.isSafeInteger(m.port) &&
          m.port > 0 &&
          m.port <= 65535,
      );
      assert(
        typeof m.nativePid === "number" &&
          Number.isSafeInteger(m.nativePid) &&
          m.nativePid > 1 &&
          !pids.has(m.nativePid),
      );
      assert(typeof m.token === "string" && /^[a-f0-9]{48}$/.test(m.token));
      nativePid = m.nativePid;
      pids.add(nativePid);
      port = m.port;
      const url = `ws://127.0.0.1:${port}/ws`;
      const client = plan(`${stage}-client`, "websocket_client", url);
      socket = new WebSocket(url, ["corax.v1", `corax.auth.${m.token}`], {
        headers: { origin: "http://127.0.0.1:4173" },
      });
      const ready = waitForMessage(socket, isRunnerReady);
      await Promise.all([once(socket, "open"), ready]);
      outer = updateAsset(outer, client, {
        status: "created",
        expectedIdentity: { pid: process.pid, port },
      });
      try {
        await run(socket);
      } finally {
        if (socket.readyState !== WebSocket.CLOSED) {
          const end = once(socket, "close");
          socket.terminate();
          await end;
        }
        outer = updateAsset(outer, client, { status: "removed" });
      }
    } finally {
      socket?.terminate();
      if (child.connected) child.disconnect();
      const [[code, signal]] = await Promise.all([exited, ...pipes] as const);
      assert.equal(signal, null);
      assert.equal(code, 0, `cold runner ${stage} failed`);
      assert(!output && nativePid && port);
      const target = process.platform === "win32" ? nativePid : -nativePid;
      assert.throws(() => process.kill(target, 0), { code: "ESRCH" });
      assert(!existsSync(join(root, ".corax/dev", `dev-boot-${stage}`)));
      const probe = createConnection({ host: "127.0.0.1", port });
      try {
        await assert.rejects(
          once(probe, "connect", { signal: AbortSignal.timeout(3000) }),
          { code: "ECONNREFUSED" },
        );
      } finally {
        probe.destroy();
      }
      outer = updateAsset(outer, proc, { status: "removed" });
      stopped = true;
    }
  }
  function cleanup() {
    try {
      assert(stopped);
      assert.deepEqual(identity(root), baseIdentity);
      assert.deepEqual(identity(workspace), cwd);
      const database = relative(root, workspaceDatabasePath(root, workspace));
      const providerDatabase = relative(root, providerDatabasePath(root));
      const data = dirname(database);
      const legacyData = dirname(
        relative(root, legacyWorkspaceDatabasePath(root, workspace)),
      );
      const files = new Set([
        "calls.jsonl",
        "synthetic-thread.json",
        join("workspace", "app-server"),
        join("workspace", "package.json"),
      ]);
      if (providers === "same-name") {
        const source = join("workspace", "service.mjs");
        assert.equal(readFileSync(join(root, source), "utf8"), service(false));
        files.add(source);
      }
      const dirs = new Set([
        "workspace",
        join("workspace", ".corax"),
        join("workspace", ".corax", "data"),
        ".corax",
        join(".corax", "data"),
        join(".corax", "dev"),
      ]);
      for (const db of [
        database,
        providerDatabase,
        join(legacyData, "providers/settings.sqlite"),
        join(legacyData, "extensions/registry.sqlite"),
        join(".corax", "data", "memory", "memory.sqlite"),
      ]) {
        dirs.add(dirname(db));
        files.add(db);
        files.add(join(dirname(db), "asset-manifest.json"));
      }
      dirs.add(data);
      dirs.add(legacyData);
      const entries = readdirSync(root, {
        recursive: true,
        encoding: "utf8",
      }).filter((p) => p !== "manifest.json");
      for (const p of entries) {
        const info = lstatSync(join(root, p));
        assert(
          info.isDirectory()
            ? dirs.has(p)
            : info.isFile() && info.nlink === 1 && files.has(p),
          `unexpected cold fixture asset: ${p}`,
        );
      }
      for (const p of entries.sort((a, b) => b.length - a.length)) {
        if (dirs.has(p)) rmdirSync(join(root, p));
        else unlinkSync(join(root, p));
      }
      outer = updateAsset(outer, directory, { status: "removed" });
      outer = updateAsset(outer, owned, { status: "removed" });
      assert(cleanupDevInstance(outer).removed);
    } catch (error) {
      retainFailure(outer, "smoke");
      throw error;
    }
  }
  return { boot, calls, cleanup };
}
export function client(socket: WebSocket) {
  return async (command: CoraxCommand) => {
    const result: unknown = await sendCommand(
      { socket },
      randomUUID(),
      command,
    );
    assert(isCoraxCommandResultEnvelope(result));
    return result;
  };
}
