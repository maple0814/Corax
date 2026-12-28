import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  buildPackageManifest,
  validatePackageManifest,
  validateRuntimeMetadata,
  writePackageManifest,
  type PackageManifestMetadata,
} from "../../../scripts/package-preflight.js";
import { resolveAppleSigningIdentity } from "../../../scripts/package-signing.js";

const metadata: PackageManifestMetadata = {
  product: "Corax",
  identifier: "ai.corax.desktop",
  version: "0.9.0",
  protocolVersion: 1,
  platform: "darwin",
  arch: "arm64",
};

test("resolves the configured macOS signing identity without shell parsing", () => {
  assert.equal(resolveAppleSigningIdentity(undefined), "-");
  assert.equal(resolveAppleSigningIdentity("   "), "-");
  assert.equal(
    resolveAppleSigningIdentity("Developer ID Application: Corax, Inc."),
    "Developer ID Application: Corax, Inc.",
  );
  assert.equal(
    resolveAppleSigningIdentity("  Developer ID Application: Corax, Inc.  "),
    "Developer ID Application: Corax, Inc.",
  );
});

function fixture(t: test.TestContext, assets: readonly string[]) {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-package-preflight-")),
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const asset of assets) {
    const parts = asset.split("/");
    const file = parts.pop();
    assert.ok(file);
    const folder = join(root, ...parts);
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, file), `${asset}\n`);
  }
  return root;
}

test("builds a stable manifest and validates the package assets", (t) => {
  const assets = [
    "runtime/node",
    "Contents/MacOS/corax-desktop",
    "runtime/runner.mjs",
    "Contents/Info.plist",
  ];
  const root = fixture(t, assets);
  mkdirSync(join(root, "Contents/Resources"), { recursive: true });
  const manifest = buildPackageManifest({
    ...metadata,
    root,
    assets,
    preSignAssets: ["Contents/MacOS/corax-desktop"],
  });
  assert.deepEqual(
    manifest.assets.map((asset) => asset.path),
    [...assets].sort(),
  );
  assert.equal(
    manifest.assets.find(
      (asset) => asset.path === "Contents/MacOS/corax-desktop",
    )?.verification,
    "pre-sign",
  );
  const written = writePackageManifest(
    root,
    manifest,
    "Contents/Resources/asset-manifest.json",
  );
  assert.equal(
    written.path,
    join(root, "Contents/Resources/asset-manifest.json"),
  );
  assert.equal(
    JSON.parse(readFileSync(written.path, "utf8")).assets.length,
    assets.length,
  );
  assert.deepEqual(
    validatePackageManifest(root, manifest, metadata, assets),
    manifest,
  );
  writeFileSync(join(root, "Contents/MacOS/corax-desktop"), "signed\n");
  assert.deepEqual(
    validatePackageManifest(root, manifest, metadata, assets, "post-sign"),
    manifest,
  );
});

test("post-sign still verifies ordinary runtime assets", (t) => {
  const assets = [
    "Contents/Info.plist",
    "Contents/MacOS/corax-desktop",
    "runtime/node",
    "runtime/NODE-LICENSE.txt",
  ];
  const root = fixture(t, assets);
  const manifest = buildPackageManifest({
    ...metadata,
    root,
    assets,
    preSignAssets: ["Contents/MacOS/corax-desktop"],
  });

  writeFileSync(join(root, "Contents/MacOS/corax-desktop"), "signed\n");
  assert.doesNotThrow(() =>
    validatePackageManifest(root, manifest, metadata, assets, "post-sign"),
  );

  writeFileSync(join(root, "runtime/NODE-LICENSE.txt"), "tampered\n");
  assert.throws(
    () =>
      validatePackageManifest(root, manifest, metadata, assets, "post-sign"),
    /package_asset_digest_mismatch|package_asset_size_mismatch/,
  );
});

test("allows pre-sign only for the macOS main executable", (t) => {
  const root = fixture(t, ["Contents/MacOS/corax-desktop", "runtime/node"]);
  assert.throws(
    () =>
      buildPackageManifest({
        ...metadata,
        root,
        assets: ["Contents/MacOS/corax-desktop", "runtime/node"],
        preSignAssets: ["runtime/node"],
      }),
    /package_manifest_pre_sign_asset_invalid/,
  );

  const windowsMetadata = { ...metadata, platform: "win32" };
  const windowsRoot = fixture(t, ["Corax.exe", "runtime/node.exe"]);
  assert.throws(
    () =>
      buildPackageManifest({
        ...windowsMetadata,
        root: windowsRoot,
        assets: ["Corax.exe", "runtime/node.exe"],
        preSignAssets: ["Corax.exe"],
      }),
    /package_manifest_pre_sign_asset_invalid/,
  );
});

test("rejects forged pre-sign markers during post-sign validation", (t) => {
  const assets = ["Contents/MacOS/corax-desktop", "runtime/node"];
  const root = fixture(t, assets);
  const manifest = buildPackageManifest({
    ...metadata,
    root,
    assets,
    preSignAssets: ["Contents/MacOS/corax-desktop"],
  });
  const forged = {
    ...manifest,
    assets: manifest.assets.map((asset) =>
      asset.path === "runtime/node"
        ? { ...asset, verification: "pre-sign" as const }
        : asset,
    ),
  };
  assert.throws(
    () => validatePackageManifest(root, forged, metadata, assets, "post-sign"),
    /package_manifest_pre_sign_asset_invalid/,
  );
});

test("validates runtime metadata against the package identity", (t) => {
  const root = fixture(t, ["runtime/runtime.json"]);
  const runtime = join(root, "runtime/runtime.json");
  writeFileSync(
    runtime,
    JSON.stringify({
      version: metadata.version,
      protocolVersion: metadata.protocolVersion,
      platform: metadata.platform,
      arch: metadata.arch,
      node: "node",
      runner: "runner",
      keyring: "keyring",
    }),
  );
  assert.doesNotThrow(() =>
    validateRuntimeMetadata(root, metadata, "runtime/runtime.json"),
  );
  for (const patch of [
    { version: "0.9.1" },
    { platform: "win32" },
    { arch: "x64" },
    { protocolVersion: 2 },
  ]) {
    writeFileSync(
      runtime,
      JSON.stringify({
        version: metadata.version,
        protocolVersion: metadata.protocolVersion,
        platform: metadata.platform,
        arch: metadata.arch,
        ...patch,
      }),
    );
    assert.throws(
      () => validateRuntimeMetadata(root, metadata, "runtime/runtime.json"),
      /package_runtime_metadata_mismatch/,
    );
  }
  writeFileSync(runtime, "not-json");
  assert.throws(
    () => validateRuntimeMetadata(root, metadata, "runtime/runtime.json"),
    /package_runtime_metadata_invalid/,
  );
});

test("covers the Windows portable asset set without a Tauri process", (t) => {
  const assets = [
    "runtime/node.exe",
    "runtime/runner.mjs",
    "runtime/keyring.node",
    "runtime/runtime.json",
    "Corax.exe",
  ];
  const root = fixture(t, assets);
  const windowsMetadata = { ...metadata, platform: "win32" };
  const manifest = buildPackageManifest({
    ...windowsMetadata,
    root,
    assets,
  });
  assert.doesNotThrow(() =>
    validatePackageManifest(root, manifest, windowsMetadata, assets),
  );
});

test("fails closed for missing, tampered and mismatched package assets", (t) => {
  const assets = ["Contents/Info.plist", "Contents/MacOS/corax-desktop"];
  const root = fixture(t, assets);
  assert.throws(
    () =>
      buildPackageManifest({
        ...metadata,
        root,
        assets: [...assets, "runtime/node"],
      }),
    /package_asset_missing/,
  );
  const manifest = buildPackageManifest({ ...metadata, root, assets });
  writePackageManifest(root, manifest);
  writeFileSync(join(root, assets[0]), "tampered\n");
  assert.throws(
    () => validatePackageManifest(root, manifest, metadata, assets),
    /package_asset_digest_mismatch|package_asset_size_mismatch/,
  );
  assert.throws(
    () =>
      validatePackageManifest(
        root,
        manifest,
        { ...metadata, version: "0.9.1" },
        assets,
      ),
    /package_manifest_version_mismatch/,
  );
});

test("rejects unsafe paths, duplicates and incomplete manifests", (t) => {
  const root = fixture(t, ["asset"]);
  assert.throws(
    () =>
      buildPackageManifest({
        ...metadata,
        root,
        assets: ["asset"],
        preSignAssets: ["missing"],
      }),
    /package_manifest_pre_sign_asset_missing/,
  );
  assert.throws(
    () => buildPackageManifest({ ...metadata, root, assets: ["../asset"] }),
    /package_asset_path_invalid/,
  );
  assert.throws(
    () =>
      buildPackageManifest({ ...metadata, root, assets: ["asset", "asset"] }),
    /package_manifest_duplicate_asset/,
  );
  const manifest = buildPackageManifest({
    ...metadata,
    root,
    assets: ["asset"],
  });
  assert.throws(
    () =>
      validatePackageManifest(root, { ...manifest, assets: [] }, metadata, [
        "asset",
      ]),
    /package_asset_missing_from_manifest/,
  );
  const extraRoot = fixture(t, ["asset", "extra"]);
  const extraManifest = buildPackageManifest({
    ...metadata,
    root: extraRoot,
    assets: ["asset", "extra"],
  });
  assert.throws(
    () =>
      validatePackageManifest(extraRoot, extraManifest, metadata, ["asset"]),
    /package_manifest_unexpected_asset/,
  );
  assert.throws(
    () =>
      validatePackageManifest(
        root,
        { ...manifest, schemaVersion: 2 } as unknown,
        metadata,
        ["asset"],
      ),
    /package_manifest_invalid/,
  );
});
