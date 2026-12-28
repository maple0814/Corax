import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  createDevInstance,
  registerAsset,
  retainFailure,
  updateAsset,
} from "../src/isolation/manifest.js";
import { exercisePayment } from "../../../scripts/fixtures/payment-windows.js";
import { paymentFiles } from "./fixtures/payment-files.js";

for (const unknown of [true, false]) {
  test(`payment never restarts a failed V1; ${unknown ? "unverified exit retains files and receipts" : "verified exit releases owned files"}`, async (t) => {
    const root = realpathSync(
      mkdtempSync(join(tmpdir(), "corax-payment-exit-")),
    );
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const instanceId = `dev-window-probe-${randomUUID()}`;
    const workspace = join(root, ".corax/dev", instanceId, "workspace");
    const initial = createDevInstance({
      projectRoot: root,
      workspace,
      instanceId,
      coraxVersion: "test",
    });
    const assetId = instanceId + ":workspace";
    const receipt = {
      instance: registerAsset(initial, {
        assetId,
        assetType: "temporary_directory",
        scope: "app",
        locator: workspace,
        createdBy: "corax/test",
        createdAt: new Date().toISOString(),
        owner: "corax_owned",
        creationIntentId: assetId,
        dependencies: [instanceId + ":instance-dir"],
        cleanupPolicy: "remove_if_empty",
        userData: false,
        secretBearing: false,
        status: "planned",
      }),
    };
    mkdirSync(workspace, { mode: 0o700 });
    const dir = lstatSync(workspace);
    receipt.instance = updateAsset(receipt.instance, assetId, {
      status: "created",
      expectedIdentity: { device: dir.dev, inode: dir.ino },
    });
    const interrupted = new Error("shutdown_unknown");
    const failure = unknown ? interrupted : new Error("window_failed");
    let starts = 0;
    await assert.rejects(
      exercisePayment(
        workspace,
        receipt,
        true,
        async (_, scenario, fixture, options) => {
          starts++;
          assert.equal(scenario, "payment");
          assert.deepEqual(options, { payment: "before" });
          assert(fixture);
          fixture.stage("ready");
          throw failure;
        },
        (e) => e === interrupted,
      ),
      (e) => e === failure,
    );
    assert.equal(starts, 1);
    const wanted: Record<string, string> = {
      ...paymentFiles(),
      ".payment-result": "1",
    };
    const files = receipt.instance.manifest.assets.filter(
      (a) => a.assetType === "fixture_source",
    );
    assert.equal(files.length, Object.keys(wanted).length);
    assert.deepEqual(
      readdirSync(workspace).sort(),
      unknown ? Object.keys(wanted).sort() : [],
    );
    for (const item of files) {
      assert.equal(item.status, unknown ? "created" : "removed");
      if (!unknown) continue;
      assert.equal(lstatSync(item.locator).ino, item.expectedIdentity?.inode);
      const name = Object.keys(wanted).find(
        (n) => join(workspace, n) === item.locator,
      );
      assert(name);
      assert.equal(readFileSync(item.locator, "utf8"), wanted[name]);
    }
    if (unknown) {
      retainFailure(receipt.instance, "smoke");
      const saved = JSON.parse(
        readFileSync(receipt.instance.manifestPath, "utf8"),
      );
      assert.equal(saved.cleanupFailure.status, "PARTIAL");
      assert.deepEqual(saved.assets, receipt.instance.manifest.assets);
    }
  });
}
