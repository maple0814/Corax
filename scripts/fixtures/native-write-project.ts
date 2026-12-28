import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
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
  registerAsset,
  retainFailure,
  updateAsset,
  type DevInstance,
} from "../../apps/runner/src/isolation/manifest.js";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import { writeContent, writeFile } from "./native-write-observer.js";

function identity(path: string) {
  const st = lstatSync(path);
  assert(!st.isSymbolicLink() && realpathSync(path) === path);
  return { device: st.dev, inode: st.ino };
}
export function nativeWriteProject(isLive: boolean) {
  const id = `dev-write-receipt-${randomUUID()}`;
  const root = realpathSync(projectRoot());
  const workspace = join(root, ".corax", "dev", id, "workspace");
  let instance = createDevInstance({
    projectRoot: root,
    workspace,
    coraxVersion: CORAX_VERSION,
    instanceId: id,
  });
  function plan(name: string, type: string, locator: string, userData = false) {
    const assetId = `${id}:${name}`;
    instance = registerAsset(instance, {
      assetId,
      assetType: type,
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
  function created(assetId: string, path: string) {
    instance = updateAsset(instance, assetId, {
      status: "created",
      expectedIdentity: identity(path),
    });
  }
  const folder = plan("workspace", "test_project", workspace, true);
  mkdirSync(workspace, { mode: 0o700 });
  created(folder, workspace);
  const folderIdentity = identity(workspace);
  const history = workspaceDatabasePath(workspace);
  const database = plan("history", "sqlite_database", history, true);
  let historyIdentity: ReturnType<typeof identity> | undefined;
  const output = join(workspace, writeFile);
  const candidate = plan("output", "synthetic_test_data", output, true);
  const allowed = [".corax", writeFile];
  if (!isLive) {
    for (const [name, content] of [
      [
        "app-server",
        readFileSync(new URL("./native-write.mjs", import.meta.url)),
      ],
      ["package.json", '{"type":"module"}'],
    ] as const) {
      const path = join(workspace, name);
      const asset = plan(name, "synthetic_cli_fixture", path);
      writeFileSync(path, content, { flag: "wx", mode: 0o600 });
      created(asset, path);
      allowed.push(name);
    }
  }
  function snapshot() {
    const st = lstatSync(output, { bigint: true });
    assert(st.isFile() && st.nlink === 1n && realpathSync(output) === output);
    const contents = readFileSync(output, "utf8");
    assert([writeContent, `${writeContent}\n`].includes(contents));
    return {
      device: String(st.dev),
      inode: String(st.ino),
      size: String(st.size),
      mtimeNs: String(st.mtimeNs),
      ctimeNs: String(st.ctimeNs),
      digest: createHash("sha256").update(contents).digest("hex"),
    };
  }
  return {
    id,
    root,
    workspace,
    history,
    plan,
    runnerWriter(generation: 0 | 1) {
      const path = join(
        instance.manifest.instanceDir,
        `runner-${generation}.json`,
      );
      const asset = plan(
        `runner-${generation}`,
        "runner_manifest_receipt",
        path,
      );
      let expected: ReturnType<typeof identity> | undefined;
      return (
        current: DevInstance,
        assetId: string,
        fields: Parameters<typeof updateAsset>[2],
      ) => {
        const next = updateAsset(current, assetId, fields);
        if (expected) assert.deepEqual(identity(path), expected);
        writeFileSync(path, JSON.stringify(next.manifest, null, 2) + "\n", {
          flag: expected ? "w" : "wx",
          mode: 0o600,
        });
        if (!expected) {
          created(asset, path);
          expected = identity(path);
        }
        return next;
      };
    },
    clientCreated(asset: string, port: number) {
      instance = updateAsset(instance, asset, {
        status: "created",
        expectedIdentity: { port, pid: process.pid },
      });
    },
    clientRemoved(asset: string) {
      instance = updateAsset(instance, asset, { status: "removed" });
    },
    snapshot,
    bindHistory() {
      historyIdentity = identity(history);
      created(database, history);
    },
    finish(hasFailed: boolean) {
      try {
        assert.deepEqual(identity(workspace), folderIdentity);
        if (existsSync(output)) created(candidate, output);
        if (!hasFailed) {
          assert.deepEqual(identity(history), historyIdentity);
          assert.deepEqual(readdirSync(workspace).sort(), allowed.sort());
          snapshot();
        }
      } catch (error) {
        hasFailed = true;
        throw error;
      } finally {
        if (hasFailed) retainFailure(instance, "smoke");
      }
    },
  };
}
