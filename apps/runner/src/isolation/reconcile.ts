import {
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { isAbsolute, join } from "node:path";
import { CORAX_VERSION } from "@corax/protocol";
import { workspaceDatabasePath } from "../persistence/session-repository.js";
import {
  unassociatedDirectory,
  unassociatedHistory,
} from "../config/unassociated.js";
import { managedCoraxDir } from "./manifest.js";

function absent(pid: unknown, group = false): boolean {
  if (
    typeof pid !== "number" ||
    !Number.isSafeInteger(pid) ||
    pid < 2 ||
    pid > 2147483647
  )
    return false;
  try {
    process.kill(group ? -pid : pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}
function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

// Never signal a process from a stale PID. Only reclaim the single known receipt
// after both owners (and the detached group on macOS) have disappeared.
function reclaim(root: string, dir: string, id: string): boolean {
  const path = join(dir, "manifest.json");
  if (
    !/^app-[a-f0-9]{32}$/.test(id) ||
    !lstatSync(dir).isDirectory() ||
    realpathSync(dir) !== dir ||
    readdirSync(dir).length !== 1
  )
    return false;
  const info = lstatSync(path);
  if (!info.isFile() || info.nlink !== 1 || info.size > 65536) return false;
  const raw = readFileSync(path, "utf8");
  const value: unknown = JSON.parse(raw);
  if (
    !record(value) ||
    Object.keys(value).length !== 8 ||
    value.mode !== "desktop" ||
    value.instanceId !== id ||
    value.instanceDir !== dir ||
    value.schemaVersion !== 1 ||
    value.coraxVersion !== CORAX_VERSION ||
    typeof value.workspace !== "string" ||
    !isAbsolute(value.workspace) ||
    typeof value.createdAt !== "string" ||
    !Number.isFinite(Date.parse(value.createdAt)) ||
    !Array.isArray(value.assets) ||
    value.assets.length !== 6
  )
    return false;
  const kinds = [
    "temporary_directory",
    "runner_process",
    "loopback_listener",
    "process",
    "ephemeral_token",
    "sqlite_database",
  ];
  const ids = [
    "instance-dir",
    "runner",
    "runner-listener",
    "codex-app-server",
    "runner-session-token",
    "history-database",
  ];
  const policies = [
    "remove_after_process_tree_is_stopped",
    "supervisor_pipe_eof",
    "close_before_instance_cleanup",
    "terminate_verified_process_tree",
    "invalidate_after_listener_closes",
    "retain_until_user_data_delete_with_wal_and_shm",
  ];
  for (const [i, a] of value.assets.entries()) {
    const dependencies = i === 0 ? [] : [`${id}:${i === 4 ? ids[2] : ids[0]}`];
    if (
      !record(a) ||
      Object.keys(a).length !== (i === 0 || i === 5 ? 13 : 14) ||
      a.scope !== (i === 5 ? "user" : "app") ||
      a.creationIntentId !== `${id}:${i < 2 ? "bootstrap" : ids[i]}` ||
      !isDeepStrictEqual(dependencies, a.dependencies) ||
      a.cleanupPolicy !== policies[i] ||
      typeof a.createdAt !== "string" ||
      !Number.isFinite(Date.parse(a.createdAt))
    )
      return false;
    if (
      !record(a) ||
      a.assetId !== `${id}:${ids[i]}` ||
      a.assetType !== kinds[i] ||
      a.createdBy !== `corax/${CORAX_VERSION}` ||
      a.owner !== (i === 5 ? "user_data" : "corax_owned") ||
      a.userData !== (i === 5) ||
      a.secretBearing !== (i === 4) ||
      !(
        a.status === "created" ||
        (i >= 2 && i <= 4 && a.status === "removed") ||
        ((i === 2 || i === 3) && a.status === "planned")
      )
    )
      return false;
  }
  const [folder, runner, listener, codex, token, history] =
    value.assets as Record<string, unknown>[];
  const parent = runner.expectedIdentity,
    child = codex.expectedIdentity,
    port = listener.expectedIdentity,
    key = token.expectedIdentity;
  if (
    !record(parent) ||
    !Number.isSafeInteger(parent.parentPid) ||
    Object.keys(parent).length !== 4 ||
    !record(child) ||
    !record(key) ||
    key.kind !== "random_ephemeral" ||
    Object.keys(key).length !== 2 ||
    token.locator !== "memory:runner-bootstrap-session-token"
  )
    return false;
  // A deferred child has no PID. Its marker is replaced synchronously before spawn.
  // A crash during spawn remains ambiguous and must retain its manifest.
  const deferred =
    codex.status === "planned" &&
    codex.locator === "command:codex app-server --listen stdio://" &&
    isDeepStrictEqual(child, {
      parentPid: parent.pid,
      executable: "codex",
      status: "deferred",
    });
  const planned = listener.status === "planned";
  const bound = record(port) ? port.port : undefined;
  if (
    !planned &&
    (typeof bound !== "number" ||
      !Number.isInteger(bound) ||
      bound < 4310 ||
      bound > 4317)
  )
    return false;
  if (
    !isDeepStrictEqual(
      port,
      planned
        ? { host: "127.0.0.1", status: "planned" }
        : { host: "127.0.0.1", pid: parent.pid, port: bound },
    ) ||
    listener.locator !== (planned ? "planned:127.0.0.1" : `127.0.0.1:${bound}`)
  )
    return false;
  if (
    folder.locator !== dir ||
    !record(parent) ||
    parent.executable !== process.execPath ||
    parent.startedAt !== value.createdAt ||
    !absent(parent.pid) ||
    runner.locator !== `pid:${parent.pid}` ||
    (!deferred &&
      (codex.status === "planned" ||
        Object.keys(child).length !== 7 ||
        typeof child.version !== "string" ||
        child.parentPid !== parent.pid ||
        child.cwd !== value.workspace ||
        typeof child.executable !== "string" ||
        !isAbsolute(child.executable) ||
        typeof child.startedAt !== "string" ||
        !(Date.parse(child.startedAt) >= Date.parse(value.createdAt)) ||
        codex.locator !== `pid:${child.pid}` ||
        !absent(child.pid) ||
        (process.platform === "win32"
          ? child.processGroupId !== null
          : child.processGroupId !== child.pid || !absent(child.pid, true)))) ||
    !record(key) ||
    key.runnerPid !== parent.pid ||
    history.locator !==
      (value.workspace === join(root, "instances", unassociatedDirectory)
        ? unassociatedHistory(root, value.workspace)
        : workspaceDatabasePath(root, value.workspace))
  )
    return false;
  if (
    realpathSync(path) !== path ||
    lstatSync(path).ino !== info.ino ||
    readFileSync(path, "utf8") !== raw
  )
    return false;
  unlinkSync(path);
  try {
    rmdirSync(dir);
  } catch {
    writeFileSync(path, raw, { flag: "wx", mode: 0o600 });
    return false;
  }
  return true;
}
export function reconcileDesktop(root: string): number {
  const coraxDir = managedCoraxDir(root);
  const base = join(coraxDir, "instances");
  let retained = 0;
  for (const name of readdirSync(root)) {
    if (!/^app-[a-f0-9]{32}\.launch\.json$/.test(name)) continue;
    const path = join(root, name);
    try {
      const info = lstatSync(path);
      if (!info.isFile() || info.nlink !== 1 || info.size > 2048)
        throw new Error();
      const raw = readFileSync(path, "utf8"),
        entry: unknown = JSON.parse(raw);
      if (
        !record(entry) ||
        !isDeepStrictEqual(entry, {
          schemaVersion: 1,
          owner: "corax_owned",
          assetType: "runner_process",
          instanceId: name.split(".")[0],
          version: CORAX_VERSION,
          parentPid: entry.parentPid,
          status: "planned",
          cleanupPolicy: "remove_on_handoff",
        })
      )
        throw new Error();
      if (entry.parentPid === process.ppid) continue;
      if (
        !absent(entry.parentPid) ||
        lstatSync(path).ino !== info.ino ||
        readFileSync(path, "utf8") !== raw
      )
        throw new Error();
      unlinkSync(path);
    } catch {
      retained++;
    }
  }
  for (const dir of [coraxDir, base]) {
    const info = lstatSync(dir, { throwIfNoEntry: false });
    if (!info) return retained;
    if (!info.isDirectory() || realpathSync(dir) !== dir)
      throw new Error("invalid_asset_root");
  }
  const entries = readdirSync(base);
  for (const id of entries) {
    try {
      if (id === unassociatedDirectory) {
        unassociatedHistory(root, join(base, id));
        continue;
      }
      if (reclaim(root, join(base, id), id)) continue;
    } catch {
      /* Retain all unknown or changed assets. */
    }
    retained++;
  }
  return retained;
}
