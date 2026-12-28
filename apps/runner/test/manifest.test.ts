import assert from "node:assert/strict";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { cleanupDevInstance } from "../src/isolation/cleanup.js";
import { createDevInstance, registerAsset } from "../src/isolation/manifest.js";

function makeProject(): {
  root: string;
  workspace: string;
  remove: () => void;
} {
  const root = mkdtempSync(join(tmpdir(), "corax-manifest-test-"));
  const workspace = join(root, "workspace");
  mkdirSync(workspace);
  return {
    root,
    workspace,
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}

test("creates an isolated instance and removes only its manifest-owned directory", () => {
  const project = makeProject();
  try {
    const instance = createDevInstance({
      projectRoot: project.root,
      workspace: project.workspace,
      coraxVersion: "0.1.0",
      instanceId: "dev-fixture",
    });
    const result = cleanupDevInstance(instance);

    assert.equal(result.removed, true);
    assert.deepEqual(result.retained, []);
  } finally {
    project.remove();
  }
});

test("rejects traversal-shaped instance ids before writing outside the managed root", () => {
  const project = makeProject();
  try {
    assert.throws(
      () =>
        createDevInstance({
          projectRoot: project.root,
          workspace: project.workspace,
          coraxVersion: "0.1.0",
          instanceId: "dev-../../outside",
        }),
      /invalid Corax instance id/,
    );
    assert.equal(existsSync(join(project.root, ".corax")), false);
  } finally {
    project.remove();
  }
});

test("does not overwrite an existing instance or remove unregistered instance files", () => {
  const project = makeProject();
  try {
    const instance = createDevInstance({
      projectRoot: project.root,
      workspace: project.workspace,
      coraxVersion: "0.1.0",
      instanceId: "dev-fixture",
    });
    const manifestBefore = readFileSync(instance.manifestPath, "utf8");
    assert.throws(
      () =>
        createDevInstance({
          projectRoot: project.root,
          workspace: project.workspace,
          coraxVersion: "0.1.0",
          instanceId: "dev-fixture",
        }),
      /EEXIST/,
    );
    writeFileSync(
      join(instance.manifest.instanceDir, "unregistered.txt"),
      "retain",
    );

    const result = cleanupDevInstance(instance);

    assert.equal(result.removed, false);
    assert.match(result.retained.join(" "), /unregistered instance files/);
    assert.equal(readFileSync(instance.manifestPath, "utf8"), manifestBefore);
  } finally {
    project.remove();
  }
});

test("refuses to remove an instance while a registered process is unresolved", () => {
  const project = makeProject();
  try {
    const instance = createDevInstance({
      projectRoot: project.root,
      workspace: project.workspace,
      coraxVersion: "0.1.0",
      instanceId: "dev-fixture",
    });
    const withProcess = registerAsset(instance, {
      assetId: "dev-fixture:process",
      assetType: "process",
      scope: "app",
      locator: "pid:1234",
      createdBy: "corax/0.1.0",
      createdAt: new Date().toISOString(),
      owner: "corax_owned",
      creationIntentId: "dev-fixture:process",
      expectedIdentity: { pid: 1234 },
      dependencies: ["dev-fixture:instance-dir"],
      cleanupPolicy: "terminate_verified_process_tree",
      userData: false,
      secretBearing: false,
      status: "created",
    });

    const result = cleanupDevInstance(withProcess);

    assert.equal(result.removed, false);
    assert.match(result.retained.join(" "), /assets still require cleanup/);
  } finally {
    project.remove();
  }
});

test("rejects managed-root symlinks", () => {
  const project = makeProject();
  try {
    const outside = join(project.root, "outside");
    mkdirSync(outside);
    symlinkSync(outside, join(project.root, ".corax"), "junction");
    assert.throws(
      () =>
        createDevInstance({
          projectRoot: project.root,
          workspace: project.workspace,
          coraxVersion: "0.1.0",
          instanceId: "dev-fixture",
        }),
      /real directory/,
    );
    assert.equal(existsSync(join(outside, "dev")), false);
  } finally {
    project.remove();
  }
});

test("a modified on-disk ownership receipt blocks writes and automatic cleanup", () => {
  const project = makeProject();
  try {
    const instance = createDevInstance({
      projectRoot: project.root,
      workspace: project.workspace,
      coraxVersion: "0.1.0",
    });
    const changed = JSON.parse(readFileSync(instance.manifestPath, "utf8"));
    changed.assets[0].owner = "external";
    writeFileSync(instance.manifestPath, JSON.stringify(changed));
    assert.throws(
      () => registerAsset(instance, instance.manifest.assets[0]),
      /receipt changed/,
    );
    assert.equal(cleanupDevInstance(instance).removed, false);
    assert.equal(
      JSON.parse(readFileSync(instance.manifestPath, "utf8")).assets[0].owner,
      "external",
    );
  } finally {
    project.remove();
  }
});

test("desktop instances use a projectRoot that is already .corax", () => {
  const project = makeProject();
  const coraxRoot = join(project.root, ".corax");
  mkdirSync(coraxRoot);
  try {
    const instance = createDevInstance({
      mode: "desktop",
      projectRoot: coraxRoot,
      workspace: project.workspace,
      coraxVersion: "0.1.0",
      instanceId: "app-0123456789abcdef0123456789abcdef",
    });
    assert.equal(
      instance.manifest.instanceDir,
      join(realpathSync(coraxRoot), "instances", instance.manifest.instanceId),
    );
    assert.equal(existsSync(join(coraxRoot, ".corax")), false);
    assert.equal(cleanupDevInstance(instance).removed, true);
  } finally {
    project.remove();
  }
});
