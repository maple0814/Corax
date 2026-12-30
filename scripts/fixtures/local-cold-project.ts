import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  CORAX_VERSION,
  projectRoot,
} from "../../apps/runner/src/config/index.js";
import {
  createDevInstance,
  managedCoraxDir,
  registerAsset,
  retainFailure,
  updateAsset,
  type AssetRecord,
} from "../../apps/runner/src/isolation/manifest.js";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import type { ColdMode, ColdScenario } from "./local-cold-contract.js";

export const workflowSample = "Corax local workflow acceptance fixture.\n";

function identity(path: string) {
  const info = lstatSync(path);
  assert.equal(realpathSync(path), path);
  assert(!info.isSymbolicLink());
  return { device: info.dev, inode: info.ino };
}
export function localColdProject(
  mode: ColdMode,
  scenario: ColdScenario = "marker",
  previous?: string,
  managedRoot?: string,
) {
  const id = `dev-local-cold-${randomUUID()}`;
  const root = realpathSync(managedRoot ?? projectRoot());
  const base = managedCoraxDir(root);
  if (managedRoot)
    assert(
      root === base && !previous && mode === "real" && scenario === "marker",
    );
  if (previous)
    assert(
      mode === "real" &&
        scenario === "marker" &&
        /^dev-local-cold-[a-f0-9-]{36}$/.test(previous),
    );
  const workspace = join(base, "dev", previous ?? id, "workspace");
  if (previous) {
    const receipt = join(root, ".corax", "dev", previous, "manifest.json");
    identity(receipt);
    const saved = JSON.parse(readFileSync(receipt, "utf8"));
    assert(
      saved.instanceId === previous &&
        saved.workspace === workspace &&
        saved.mode === "dev-isolated" &&
        Array.isArray(saved.assets),
    );
    for (const [kind, path] of [
      ["test_project", workspace],
      ["sqlite_database", workspaceDatabasePath(root, workspace)],
    ]) {
      const records = saved.assets.filter(
        (a: AssetRecord) =>
          a.assetType === kind &&
          a.status === "created" &&
          a.locator === path &&
          a.userData === true,
      );
      assert.equal(records.length, 1);
      assert.deepEqual(identity(path), records[0].expectedIdentity);
    }
    assert.deepEqual(readdirSync(workspace), [".corax"]);
  }
  let instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: CORAX_VERSION,
    instanceId: id,
  });
  function plan(
    name: string,
    assetType: string,
    locator: string,
    userData = false,
  ) {
    const assetId = `${id}:${name}`;
    instance = registerAsset(instance, {
      assetId,
      assetType,
      locator,
      scope: userData ? "workspace" : "app",
      createdBy: `corax/${CORAX_VERSION}`,
      createdAt: new Date().toISOString(),
      owner: userData ? "user_data" : "corax_owned",
      creationIntentId: assetId,
      dependencies: [`${id}:instance-dir`],
      userData,
      secretBearing: false,
      status: "planned",
      cleanupPolicy: userData
        ? "retain_until_user_data_delete"
        : "verify_identity_before_cleanup",
    });
    return assetId;
  }
  function update(assetId: string, value: Partial<AssetRecord>) {
    instance = updateAsset(instance, assetId, value);
  }
  const directory = plan("workspace", "test_project", workspace, true);
  if (!previous) mkdirSync(workspace, { mode: 0o700 });
  const expected = identity(workspace);
  update(directory, { status: "created", expectedIdentity: expected });
  const history = plan(
    "history",
    "sqlite_database",
    workspaceDatabasePath(root, workspace),
    true,
  );
  const allowed: string[] = managedRoot ? [] : [".corax"];
  const input = join(workspace, "probe.txt");
  let sampleIdentity: ReturnType<typeof identity> | undefined;
  if (scenario === "workflow") {
    const asset = plan("sample", "synthetic_test_data", input, true);
    writeFileSync(input, workflowSample, { flag: "wx", mode: 0o600 });
    sampleIdentity = identity(input);
    update(asset, { status: "created", expectedIdentity: sampleIdentity });
    allowed.push("probe.txt");
  }
  if (mode !== "real") {
    for (const [name, content] of [
      [
        "app-server",
        readFileSync(new URL("./local-cold-native.mjs", import.meta.url)),
      ],
      ["package.json", '{"type":"module"}'],
    ] as const) {
      const path = join(workspace, name);
      allowed.push(name);
      const asset = plan(name, "synthetic_cli_fixture", path);
      writeFileSync(path, content, { flag: "wx", mode: 0o600 });
      update(asset, { status: "created", expectedIdentity: identity(path) });
    }
  }
  let databaseIdentity: ReturnType<typeof identity> | undefined;
  function check() {
    assert.deepEqual(identity(workspace), expected);
    assert.deepEqual(readdirSync(workspace).sort(), allowed.sort());
    if (sampleIdentity) {
      assert.deepEqual(identity(input), sampleIdentity);
      const sample = lstatSync(input);
      assert(
        sample.isFile() &&
          sample.nlink === 1 &&
          sample.size === Buffer.byteLength(workflowSample),
      );
      assert.equal(readFileSync(input, "utf8"), workflowSample);
    }
    const path = workspaceDatabasePath(root, workspace);
    const info = lstatSync(path);
    assert(info.isFile() && info.nlink === 1 && info.size > 0);
    databaseIdentity ??= identity(path);
    assert.deepEqual(identity(path), databaseIdentity);
    update(history, { status: "created", expectedIdentity: databaseIdentity });
  }
  return {
    id,
    scenario,
    workspace,
    plan,
    update,
    check,
    // Only the paired API fixture may add its two pre-registered outputs.
    retainCandidate(file: "guard.js" | "notify.js", assetId: string) {
      const path = join(workspace, file);
      const st = lstatSync(path, { throwIfNoEntry: false });
      if (!st) {
        update(assetId, { status: "failed" });
        return;
      }
      assert(st.isFile() && st.nlink === 1);
      update(assetId, { status: "created", expectedIdentity: identity(path) });
      allowed.push(file);
    },
    retain(failed: boolean) {
      let valid = false;
      try {
        check();
        valid = true;
      } finally {
        if (failed || !valid) retainFailure(instance, "smoke");
      }
    },
  };
}
