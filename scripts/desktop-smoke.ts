import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmdirSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import { createConnection } from "node:net";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { CORAX_VERSION, projectRoot } from "../apps/runner/src/config/index.js";
import { cleanupDevInstance } from "../apps/runner/src/isolation/cleanup.js";
import {
  createDevInstance,
  registerAsset,
  updateAsset,
  retainFailure,
} from "../apps/runner/src/isolation/manifest.js";

function listening(port: number): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.setTimeout(1000);
    socket.once("timeout", () => {
      socket.destroy();
      reject(new Error("listener_timeout"));
    });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", (error: NodeJS.ErrnoException) =>
      error.code === "ECONNREFUSED" ? resolve(false) : reject(error),
    );
  });
}

function absent(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function inspect(path: string, id: string, workspace: string) {
  const manifest: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (
    !record(manifest) ||
    manifest.instanceId !== id ||
    manifest.workspace !== workspace ||
    !Array.isArray(manifest.assets)
  )
    return;
  const asset = (kind: string) =>
    manifest.assets instanceof Array &&
    manifest.assets.find(
      (entry: unknown) =>
        record(entry) &&
        entry.assetType === kind &&
        entry.owner === "corax_owned" &&
        entry.status === "created",
    );
  const codex: unknown = asset("process")?.expectedIdentity;
  const listener: unknown = asset("loopback_listener")?.expectedIdentity;
  if (
    !record(codex) ||
    !record(listener) ||
    !asset("ephemeral_token") ||
    listener.host !== "127.0.0.1" ||
    listener.port !== 4310 ||
    typeof codex.pid !== "number" ||
    codex.pid < 2 ||
    codex.pid !== codex.processGroupId ||
    typeof listener.pid !== "number" ||
    listener.pid < 2 ||
    listener.pid !== codex.parentPid
  )
    return;
  const rows = execFileSync(
    "/bin/ps",
    ["-o", "pid=,ppid=,pgid=", "-p", `${listener.pid},${codex.pid}`],
    { encoding: "utf8" },
  )
    .trim()
    .split("\n")
    .map((row) => row.trim().split(/\s+/).map(Number));
  const runner = rows.find(([pid]) => pid === listener.pid);
  if (
    !runner ||
    runner[2] !== listener.pid ||
    !rows.some(
      ([pid, parent, group]) =>
        pid === codex.pid && parent === listener.pid && group === pid,
    )
  )
    return;
  return {
    desktop: runner[1],
    runner: listener.pid,
    codex: codex.pid,
    group: codex.pid,
    version:
      typeof codex.version === "string" && /^\d+\.\d+\.\d+$/.test(codex.version)
        ? codex.version
        : "unknown",
  };
}

async function runWindow(
  workspace: string,
  scenario: "cold" | "restart" | "expiry",
): Promise<void> {
  if ((await listening(4173)) || (await listening(4310)))
    throw new Error("ports_busy");
  const id = `dev-desktop-${randomUUID()}`;
  const dir = join(projectRoot(), ".corax/dev", id);
  const manifest = join(dir, "manifest.json");
  const child = spawn(
    "npm",
    ["run", "tauri:dev", "--", "--no-watch", "--features", "desktop-smoke"],
    {
      cwd: projectRoot(),
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        CORAX_WORKSPACE: workspace,
        CORAX_SMOKE_CASE: scenario,
        CORAX_SMOKE_INSTANCE: id,
      },
    },
  );
  let passed = false;
  let failed = false;
  let observed: ReturnType<typeof inspect>;
  const closed = new Promise<number | null>((resolve, reject) => {
    child.once("close", resolve);
    child.once("error", reject);
  });
  const output = (line: string) => {
    const reason = /^CORAX_WINDOW_REASON (.+)$/.exec(line)?.[1];
    if (reason) console.log(scenario, "reason", reason);
    const stage =
      /^CORAX_WINDOW (ready|width320|width768|width1440|first|second|stopping|approval|expired|restart|passed|failed|close_failed)$/.exec(
        line,
      )?.[1];
    if (stage) {
      console.log(scenario, stage);
      if (stage === "passed") passed = true;
      if (stage.endsWith("failed")) failed = true;
    }
    if (
      /Corax Runner (exited|exceeded)|Corax dev-isolated runner error|Could not verify Corax Runner/.test(
        line,
      )
    )
      failed = true;
  };
  for (const input of [child.stdout, child.stderr])
    createInterface({ input }).on("line", output);
  const timer = setInterval(() => {
    if (!observed && existsSync(manifest)) {
      try {
        observed = inspect(manifest, id, workspace);
      } catch {
        /* atomic updates or startup */
      }
      if (observed) console.log(scenario, "created", observed);
    }
  }, 100);
  let hardLimit: NodeJS.Timeout | undefined;
  const cancel = (): void => {
    if (hardLimit) return;
    failed = true;
    if (child.exitCode === null && child.signalCode === null)
      child.kill("SIGINT");
    hardLimit = setTimeout(() => {
      child.stdout.destroy();
      child.stderr.destroy();
      child.unref();
      console.error("Desktop shutdown unverified; retaining probe manifest");
      process.exit(2);
    }, 15_000);
  };
  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);
  const watchdog = setTimeout(
    cancel,
    scenario === "expiry" ? 540_000 : 240_000,
  );
  const exit = await closed.finally(() => {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
    clearInterval(timer);
    clearTimeout(watchdog);
    clearTimeout(hardLimit);
  });
  for (
    let n = 0;
    n < 40 && ((await listening(4173)) || (await listening(4310)));
    n++
  )
    await delay(100);
  const gone = Boolean(
    observed &&
    absent(observed.desktop) &&
    absent(observed.runner) &&
    absent(-observed.runner) &&
    absent(observed.codex) &&
    absent(-observed.group),
  );
  const removed = !existsSync(dir);
  const portsClosed = !(await listening(4173)) && !(await listening(4310));
  console.log(scenario, { exit, gone, portsClosed, removed });
  if (exit !== 0 || !passed || failed || !gone || !removed || !portsClosed)
    throw new Error("desktop_smoke_failed");
}

async function main(): Promise<void> {
  if (process.platform !== "darwin") throw new Error("macos_required");
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== "--expiry"))
    throw new Error("invalid_smoke_scenario");
  const root = projectRoot();
  const id = `dev-window-probe-${randomUUID()}`;
  const workspace = join(root, ".corax/dev", id, "workspace");
  let instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: CORAX_VERSION,
    instanceId: id,
  });
  const assetId = `${id}:workspace`;
  let identity: ReturnType<typeof statSync> | undefined;
  let failed = false;
  try {
    instance = registerAsset(instance, {
      assetId,
      assetType: "temporary_directory",
      scope: "app",
      locator: workspace,
      createdBy: `corax/${CORAX_VERSION}`,
      createdAt: new Date().toISOString(),
      owner: "corax_owned",
      creationIntentId: assetId,
      dependencies: [`${id}:instance-dir`],
      cleanupPolicy: "remove_if_empty",
      userData: false,
      secretBearing: false,
      status: "planned",
    });
    mkdirSync(workspace, { mode: 0o700 });
    identity = statSync(workspace);
    instance = updateAsset(instance, assetId, {
      status: "created",
      expectedIdentity: { device: identity.dev, inode: identity.ino },
    });
    if (args[0] === "--expiry") await runWindow(workspace, "expiry");
    else {
      await runWindow(workspace, "cold");
      await runWindow(workspace, "restart");
    }
  } catch {
    failed = true;
  }
  try {
    if (identity) {
      const current = statSync(workspace);
      if (identity.dev !== current.dev || identity.ino !== current.ino)
        throw new Error("workspace_changed");
      rmdirSync(workspace);
      instance = updateAsset(instance, assetId, { status: "removed" });
    }
    if (!cleanupDevInstance(instance).removed)
      throw new Error("probe_cleanup_failed");
  } catch {
    retainFailure(instance, "smoke");
    throw new Error("probe_cleanup_failed");
  }
  if (failed) throw new Error("desktop_smoke_failed");
}

main().catch(() => {
  console.error("Corax desktop smoke incomplete");
  process.exitCode = 1;
});
