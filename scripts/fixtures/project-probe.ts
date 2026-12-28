import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";

export function returnedDatabase(workspace: string, backupName?: string) {
  const path = workspaceDatabasePath(workspace);
  const parent = dirname(path);
  for (const child of [join(workspace, ".corax"), dirname(parent), parent]) {
    const entries = readdirSync(dirname(child));
    if (
      entries.length !== 1 ||
      entries[0] !== basename(child) ||
      !lstatSync(child).isDirectory()
    )
      throw new Error("invalid_project_path");
  }
  const receipt = join(parent, "asset-manifest.json");
  const files = [path, `${path}-wal`, `${path}-shm`];
  const allowed = new Set([...files, receipt]);
  if (backupName !== undefined) {
    if (!/^backup-[a-f0-9-]{36}\.sqlite$/.test(backupName))
      throw new Error("invalid_project_backup");
    const backup = join(parent, backupName);
    allowed.add(backup);
    allowed.add(backup + ".json");
    if (!lstatSync(backup).isFile() || !lstatSync(backup + ".json").isFile())
      throw new Error("invalid_project_backup");
  }
  for (const entry of readdirSync(parent)) {
    const file = join(parent, entry);
    const info = lstatSync(file);
    if (!allowed.has(file) || !info.isFile() || info.nlink !== 1)
      throw new Error("invalid_project_asset");
  }
  const db = lstatSync(path);
  if (!db.size || lstatSync(receipt).size > 65536)
    throw new Error("invalid_project_asset");
  const data: unknown = JSON.parse(readFileSync(receipt, "utf8"));
  if (
    !record(data) ||
    data.schemaVersion !== 1 ||
    data.workspaceId !== basename(parent) ||
    data.owner !== "user_data" ||
    data.userData !== true ||
    data.secretBearing !== false ||
    !Array.isArray(data.assets) ||
    data.assets.length !== files.length
  )
    throw new Error("invalid_project_asset");
  const assets = data.assets;
  if (
    !files.every((file, i) =>
      assets.some(
        (item: unknown) =>
          record(item) &&
          item.locator === file &&
          item.assetType ===
            ["sqlite_database", "sqlite_wal", "sqlite_shm"][i] &&
          item.status === "created" &&
          item.cleanupPolicy === "retain_until_user_data_delete",
      ),
    )
  )
    throw new Error("invalid_project_asset");
  return `${db.dev}:${db.ino}`;
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function projectProbe(workspace: string, instanceId: string) {
  const leg = process.env.CORAX_PROJECT_LEG;
  const second = process.env.CORAX_PROJECT_SECOND;
  const last = process.env.CORAX_PROJECT_RETURN;
  const a = process.env.CORAX_WORKSPACE;
  const b = process.env.CORAX_PROJECT_B;
  if (
    (leg !== "first" && leg !== "second" && leg !== "return") ||
    !second ||
    !last ||
    !a ||
    !b ||
    a === b ||
    second === last ||
    workspace !== (leg === "second" ? b : a) ||
    (instanceId === second) !== (leg === "second") ||
    (instanceId === last) !== (leg === "return")
  )
    throw new Error("invalid_project_leg");
  verifyProjectAsset(workspace, leg === "return");
  return projectRequests(leg);
}

export function verifyProjectAsset(workspace: string, returning: boolean) {
  const dir = dirname(workspace);
  const id = basename(dir);
  const path = join(dir, "manifest.json");
  const info = lstatSync(workspace);
  if (
    !info.isDirectory() ||
    realpathSync(workspace) !== workspace ||
    realpathSync(path) !== path ||
    !lstatSync(path).isFile() ||
    lstatSync(path).nlink !== 1 ||
    lstatSync(path).size > 65536
  )
    throw new Error("invalid_project_path");
  const database = returning ? returnedDatabase(workspace) : undefined;
  const manifest: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (
    !record(manifest) ||
    manifest.schemaVersion !== 1 ||
    manifest.mode !== "dev-isolated" ||
    manifest.instanceId !== id ||
    manifest.instanceDir !== dir ||
    manifest.workspace !== workspace ||
    !Array.isArray(manifest.assets) ||
    !manifest.assets.some(
      (item: unknown) =>
        record(item) &&
        item.assetId === `${id}:workspace` &&
        item.assetType === "temporary_directory" &&
        item.locator === workspace &&
        item.owner === "corax_owned" &&
        item.status === "created" &&
        item.userData === false &&
        record(item.expectedIdentity) &&
        item.expectedIdentity.device === info.dev &&
        item.expectedIdentity.inode === info.ino &&
        item.expectedIdentity.database === database,
    )
  )
    throw new Error("invalid_project_asset");
  return database;
}

export function projectRequests(leg: "first" | "second" | "return") {
  const expected = {
    first: [
      "thread/start",
      "turn/start",
      "turn/start",
      "turn/interrupt",
      "turn/start",
      ...Array.from({ length: 5 }, () => ["thread/start", "turn/start"]).flat(),
    ],
    second: ["thread/start", "turn/start"],
    return: ["thread/start", "turn/start", "thread/start", "turn/start"],
  }[leg];
  let sent = 0;
  let count = 0;
  let failed = false;
  return {
    leg,
    outgoing(value: unknown) {
      if (
        record(value) &&
        value.version === 1 &&
        typeof value.method === "string"
      ) {
        if (
          ["initialize", "model/list", "collaborationMode/list"].includes(
            value.method,
          )
        )
          return;
        if (value.method === expected[sent++]) {
          if (leg === "return" && value.method === "thread/start")
            console.log("CORAX_PROJECT_RETURN_START");
          return;
        }
      }
      failed = true;
      throw new Error("project_rpc_mismatch");
    },
    observe(method: unknown) {
      if (typeof method !== "string" || expected[count++] !== method)
        failed = true;
    },
    verify() {
      if (failed || sent !== expected.length || count !== sent)
        throw new Error("project_rpc_mismatch");
      console.log("CORAX_PROJECT_RPC", leg, count);
    },
  };
}
