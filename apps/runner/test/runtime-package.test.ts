import assert from "node:assert/strict";
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  MACOS_PACKAGE_ASSETS,
  buildPackageManifest,
  writePackageManifest,
  type PackageManifestMetadata,
} from "../../../scripts/package-preflight.js";
import { validateMacosRuntimePackage } from "../../../scripts/runtime-package.js";

const metadata: PackageManifestMetadata = {
  product: "Corax",
  identifier: "ai.corax.desktop",
  version: "0.9.0",
  protocolVersion: 1,
  platform: "darwin",
  arch: "arm64",
};

function fixture(t: test.TestContext) {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-runtime-package-")),
  );
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const app = join(root, "Corax.app");
  const runtime = join(app, "Contents/Resources/runtime");
  for (const asset of MACOS_PACKAGE_ASSETS) {
    const parts = asset.split("/");
    const file = parts.pop()!;
    mkdirSync(join(app, ...parts), { recursive: true });
    writeFileSync(join(app, ...parts, file), `${asset}\n`);
  }
  writeFileSync(join(runtime, "runtime.json"), JSON.stringify(metadata));
  const seal = () => {
    const manifest = buildPackageManifest({
      ...metadata,
      root: app,
      assets: MACOS_PACKAGE_ASSETS,
      preSignAssets: ["Contents/MacOS/corax-desktop"],
    });
    writePackageManifest(
      app,
      manifest,
      "Contents/Resources/asset-manifest.json",
    );
    return manifest;
  };
  const manifest = seal();
  return {
    root,
    app,
    runtime,
    manifest,
    manifestPath: join(app, "Contents/Resources/asset-manifest.json"),
    seal,
  };
}

test("consumes the complete macOS manifest after the main executable is signed", (t) => {
  const bundle = fixture(t);
  writeFileSync(join(bundle.app, "Contents/MacOS/corax-desktop"), "signed");
  assert.equal(validateMacosRuntimePackage(bundle.runtime, metadata), true);
});

test("rejects same-size digest changes and different-size runtime assets", (t) => {
  const bundle = fixture(t);
  const file = join(bundle.runtime, "WS-LICENSE.txt");
  const bytes = readFileSync(file);
  bytes[0] ^= 1;
  writeFileSync(file, bytes);
  assert.throws(
    () => validateMacosRuntimePackage(bundle.runtime, metadata),
    /^Error: package_asset_digest_mismatch$/,
  );
  writeFileSync(file, "changed size");
  assert.throws(
    () => validateMacosRuntimePackage(bundle.runtime, metadata),
    /^Error: package_asset_size_mismatch$/,
  );
});

test("keeps Windows portable runtime input independent of a macOS manifest", (t) => {
  const bundle = fixture(t);
  const portable = join(bundle.root, "portable", "runtime");
  mkdirSync(portable, { recursive: true });
  assert.equal(
    validateMacosRuntimePackage(portable, { ...metadata, platform: "win32" }),
    false,
  );
});

test("distinguishes a missing macOS manifest from malformed and oversized JSON", (t) => {
  const bundle = fixture(t);
  rmSync(bundle.manifestPath);
  assert.throws(
    () => validateMacosRuntimePackage(bundle.runtime, metadata),
    /^Error: package_manifest_missing$/,
  );
  for (const contents of ["{", JSON.stringify("x".repeat(65536))]) {
    writeFileSync(bundle.manifestPath, contents);
    assert.throws(
      () => validateMacosRuntimePackage(bundle.runtime, metadata),
      /^Error: package_manifest_invalid$/,
    );
  }
});

test("requires every fixed asset and the expected package metadata", (t) => {
  const bundle = fixture(t);
  writeFileSync(
    bundle.manifestPath,
    JSON.stringify({
      ...bundle.manifest,
      assets: bundle.manifest.assets.slice(1),
    }),
  );
  assert.throws(
    () => validateMacosRuntimePackage(bundle.runtime, metadata),
    /^Error: package_asset_missing_from_manifest$/,
  );
  bundle.seal();
  assert.throws(
    () =>
      validateMacosRuntimePackage(bundle.runtime, { ...metadata, arch: "x64" }),
    /^Error: package_manifest_arch_mismatch$/,
  );
});

test("cross-checks runtime metadata even when its asset digest matches", (t) => {
  const bundle = fixture(t);
  writeFileSync(
    join(bundle.runtime, "runtime.json"),
    JSON.stringify({ ...metadata, version: "0.9.1" }),
  );
  bundle.seal();
  assert.throws(
    () => validateMacosRuntimePackage(bundle.runtime, metadata),
    /^Error: package_runtime_metadata_mismatch$/,
  );
});

test("a directory alias cannot bypass the target macOS runtime manifest", (t) => {
  const bundle = fixture(t);
  const alias = join(bundle.root, "runtime-alias");
  symlinkSync(bundle.runtime, alias, "junction");
  assert.equal(validateMacosRuntimePackage(alias, metadata), true);
  rmSync(bundle.manifestPath);
  assert.throws(
    () => validateMacosRuntimePackage(alias, metadata),
    /^Error: package_manifest_missing$/,
  );
});

test("a parent directory alias still consumes the complete bundle manifest", (t) => {
  const bundle = fixture(t);
  const alias = join(bundle.root, "application-alias.app");
  symlinkSync(bundle.app, alias, "junction");
  const runtime = join(alias, "Contents/Resources/runtime");
  assert.equal(validateMacosRuntimePackage(runtime, metadata), true);
  writeFileSync(bundle.manifestPath, "bad JSON");
  assert.throws(
    () => validateMacosRuntimePackage(runtime, metadata),
    /^Error: package_manifest_invalid$/,
  );
});

test("rejects a manifest with another hard link", (t) => {
  const bundle = fixture(t);
  linkSync(bundle.manifestPath, join(bundle.root, "other-manifest.json"));
  assert.throws(
    () => validateMacosRuntimePackage(bundle.runtime, metadata),
    /^Error: package_asset_invalid$/,
  );
});

test("rejects a runtime directory redirected outside the bundle", (t) => {
  const bundle = fixture(t);
  const moved = join(bundle.root, "moved-runtime");
  renameSync(bundle.runtime, moved);
  symlinkSync(moved, bundle.runtime, "junction");
  assert.throws(
    () => validateMacosRuntimePackage(bundle.runtime, metadata),
    /^Error: package_asset_invalid$/,
  );
});
