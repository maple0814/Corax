import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import test from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import { createDevInstance, updateAsset } from "../src/isolation/manifest.js";
import { ApprovedFiles } from "../src/workspace/approved-files.js";
import {
  marker,
  markerDigest,
  MatrixProjectFailure,
  planMatrixProject,
  retainMatrixProject,
} from "../../../scripts/fixtures/matrix-project.js";

for (const fault of ["replay", "receipt_collision"] as const) {
  test(`matrix retains the verified file and PARTIAL manifest on ${fault}`, (t) => {
    const root = realpathSync(
      mkdtempSync(join(tmpdir(), "corax-test-matrix-")),
    );
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const instanceId = "dev-delegation-test";
    const workspace = join(root, ".corax", `${instanceId}-project`);
    const planned = planMatrixProject(
      createDevInstance({
        projectRoot: root,
        workspace,
        instanceId,
        coraxVersion: "test",
      }),
    );
    mkdirSync(workspace, { mode: 0o700 });
    const instance = updateAsset(planned, `${instanceId}:workspace`, {
      status: "created",
    });
    const files = new ApprovedFiles(workspace);
    const identity = files.create(marker.path, marker.text);
    const events: CoraxEvent[] = [
      {
        version: 1,
        seq: 1,
        eventId: "e",
        type: "run.fact",
        sessionId: "s",
        occurredAt: new Date().toISOString(),
        payload: {
          state: "created",
          runId: "r",
          revisionId: "v",
          hash: "a".repeat(64),
          stepId: "s1",
          harness: "codex",
          model: "test",
          index: 5,
          attempt: 1,
          file: marker.path,
          sha256: markerDigest,
          identity,
        },
      },
    ];
    const receipt = workspace + ".receipt";
    if (fault === "receipt_collision")
      writeFileSync(receipt, "reserved", { flag: "wx" });
    assert.throws(
      () => retainMatrixProject(instance, files, events, fault === "replay"),
      fault === "replay" ? /verified_after_failure/ : /EEXIST/,
    );
    const saved = JSON.parse(readFileSync(instance.manifestPath, "utf8"));
    assert.equal(saved.cleanupFailure.status, "PARTIAL");
    const result = saved.assets.find(
      (a: { assetType: string }) => a.assetType === "workspace_file",
    );
    assert.equal(result.status, "created");
    assert.equal(result.owner, "user_data");
    assert.equal(result.expectedIdentity.identity, identity);
    assert.deepEqual(files.read(marker.path), marker);
    const body = readFileSync(receipt, "utf8");
    if (fault === "receipt_collision") assert.equal(body, "reserved");
    else assert.deepEqual(JSON.parse(body).assets[1], result);
  });
}

test("an empty failed matrix project remains partial, never a successful receipt or cleanup fault", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-test-empty-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const instanceId = "dev-delegation-empty";
  const workspace = join(root, ".corax", `${instanceId}-project`);
  const planned = planMatrixProject(
    createDevInstance({
      projectRoot: root,
      workspace,
      instanceId,
      coraxVersion: "test",
    }),
  );
  mkdirSync(workspace, { mode: 0o700 });
  const instance = updateAsset(planned, `${instanceId}:workspace`, {
    status: "created",
  });
  const files = new ApprovedFiles(workspace);
  assert.throws(
    () => retainMatrixProject(instance, files, [], true),
    (error) =>
      error instanceof MatrixProjectFailure && error.reason === "no_artifact",
  );
  const saved = JSON.parse(readFileSync(instance.manifestPath, "utf8"));
  assert.equal(saved.cleanupFailure.status, "PARTIAL");
  assert.deepEqual(saved.assets, instance.manifest.assets);
  assert.throws(() => readFileSync(workspace + ".receipt"), /ENOENT/);
  files.check();
  assert.throws(
    () => retainMatrixProject(instance, files, [], false),
    (error) => error instanceof assert.AssertionError,
  );
  writeFileSync(join(workspace, "unexpected"), "preserve", { flag: "wx" });
  assert.throws(
    () => retainMatrixProject(instance, files, [], true),
    (error) => error instanceof assert.AssertionError,
  );
  assert.equal(readFileSync(join(workspace, "unexpected"), "utf8"), "preserve");
});
