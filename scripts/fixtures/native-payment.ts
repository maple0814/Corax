import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { devNull } from "node:os";
import { join } from "node:path";
import { paymentFiles } from "../../apps/runner/test/fixtures/payment-files.js";
import {
  registerAsset,
  updateAsset,
  type DevInstance,
} from "../../apps/runner/src/isolation/manifest.js";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import { testPayment, verifyHistoryAssets } from "./payment-project.js";

export const nativePaymentCases = [
  "native-payment",
  "native-decline",
  "native-cancel",
  "native-expiry",
  "native-followup",
  "native-report",
] as const;
export type NativePaymentCase = (typeof nativePaymentCases)[number];

function identity(path: string, directory = false) {
  const stat = lstatSync(path);
  assert.equal(realpathSync(path), path);
  assert(directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1);
  return { device: stat.dev, inode: stat.ino };
}

// Refuse a changed Git directory before running any post-turn Git command.
function gitSnapshot(path: string) {
  const digest = createHash("sha256");
  let entries = 0;
  function visit(dir: string, depth: number) {
    assert(depth <= 6);
    for (const name of readdirSync(dir).sort()) {
      assert(++entries <= 128);
      const file = join(dir, name);
      const stat = lstatSync(file);
      const directory = stat.isDirectory();
      digest.update(
        JSON.stringify([file, identity(file, directory), stat.size]),
      );
      if (directory) visit(file, depth + 1);
      else {
        assert(stat.size < 65536);
        digest.update(readFileSync(file));
      }
    }
  }
  visit(path, 0);
  return digest.digest("hex");
}

export function nativePaymentProject(receipt: { instance: DevInstance }) {
  const { workspace, instanceDir, instanceId, coraxVersion } =
    receipt.instance.manifest;
  assert(/^dev-window-probe-[a-f0-9-]{36}$/.test(instanceId));
  assert.equal(workspace, join(instanceDir, "workspace"));
  const root = identity(workspace, true);
  assert.deepEqual(readdirSync(workspace), []);
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["--no-pager", "-c", "core.hooksPath=" + devNull, ...args],
      {
        cwd: workspace,
        encoding: "utf8",
        timeout: 5000,
        maxBuffer: 65536,
        env: {
          PATH: process.env.PATH,
          GIT_CONFIG_GLOBAL: devNull,
          GIT_CONFIG_NOSYSTEM: "1",
          GIT_OPTIONAL_LOCKS: "0",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    ).trim();
  const filenames = Object.keys(paymentFiles());
  const gitDir = join(workspace, ".git");
  for (const [name, text] of Object.entries({
    ...paymentFiles(),
    ".git": "",
  })) {
    const locator = join(workspace, name);
    const assetId = `${instanceId}:native-payment:${name}`;
    receipt.instance = registerAsset(receipt.instance, {
      assetId,
      assetType: name === ".git" ? "fixture_git_repository" : "fixture_source",
      scope: "workspace",
      locator,
      createdBy: `corax/${coraxVersion}`,
      createdAt: new Date().toISOString(),
      owner: "user_data",
      creationIntentId: assetId,
      dependencies: [`${instanceId}:workspace`],
      cleanupPolicy: "retain_until_user_data_delete",
      userData: true,
      secretBearing: false,
      status: "planned",
    });
    if (name === ".git") mkdirSync(locator, { mode: 0o700 });
    else
      writeFileSync(locator, text.trimEnd() + "\n", {
        flag: "wx",
        mode: 0o600,
      });
    receipt.instance = updateAsset(receipt.instance, assetId, {
      status: "created",
      expectedIdentity: identity(locator, name === ".git"),
    });
  }
  git("init", "-q", "--template=");
  git("add", "--", ...filenames);
  const baseline = git("write-tree");
  assert(/^[a-f0-9]{40,64}$/.test(baseline));
  assert.equal(git("diff", "--name-only"), "");
  const fingerprint = gitSnapshot(gitDir);
  testPayment(workspace, false);
  const checkFiles = (updated: boolean) => {
    assert.deepEqual(identity(workspace, true), root);
    assert.deepEqual(
      readdirSync(workspace).sort(),
      [...filenames, ".corax", ".git"].sort(),
    );
    for (const [name, text] of Object.entries({
      ...paymentFiles(updated),
      ".git": "",
    })) {
      const path = join(workspace, name);
      const asset = receipt.instance.manifest.assets.find(
        (row) => row.locator === path,
      );
      assert.deepEqual(
        identity(path, name === ".git"),
        asset?.expectedIdentity,
      );
      if (name !== ".git") {
        const bytes = Buffer.from(text.trimEnd() + "\n");
        assert.equal(lstatSync(path).size, bytes.length);
        assert(readFileSync(path).equals(bytes));
      }
    }
    assert.equal(gitSnapshot(gitDir), fingerprint);
  };
  const verify = (updated: boolean) => {
    checkFiles(updated);
    verifyHistoryAssets(workspace, workspaceDatabasePath(workspace));
    assert.equal(
      git("diff", "--no-ext-diff", "--name-only", baseline, "--"),
      updated ? "service.mjs" : "",
    );
    const diff = git(
      "diff",
      "--no-ext-diff",
      "--no-textconv",
      baseline,
      "--",
      "service.mjs",
    );
    if (updated)
      assert.match(diff, /^\+ {2}if \(seen\(id\)\) return 'duplicate';$/m);
    else assert.equal(diff, "");
    testPayment(workspace, updated);
    console.log("native_payment verified", {
      baseline,
      updated,
      diffSha256: createHash("sha256").update(diff).digest("hex"),
    });
  };
  return {
    verify,
    stage(name: string) {
      if (name === "approval" || name.startsWith("followup_"))
        checkFiles(name !== "approval");
    },
  };
}
