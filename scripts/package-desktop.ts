import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CORAX_PROTOCOL_VERSION, CORAX_VERSION } from "@corax/protocol";
import {
  buildPackageManifest,
  MACOS_PACKAGE_ASSETS,
  validatePackageManifest,
  validateRuntimeMetadata,
  writePackageManifest,
  type PackageManifest,
  type PackageManifestMetadata,
} from "./package-preflight.js";
import { resolveAppleSigningIdentity } from "./package-signing.js";
const windows = process.platform === "win32";
if (!windows && process.platform !== "darwin")
  throw new Error("unsupported_host");
const flags = process.argv.slice(2);
if (flags.some((flag) => flag !== "--no-bundle"))
  throw new Error("unsupported_flag");
const noBundle = flags.includes("--no-bundle");
execFileSync(
  process.execPath,
  [
    "node_modules/@tauri-apps/cli/tauri.js",
    "build",
    "--config",
    "src-tauri/tauri.release.conf.json",
    ...(windows || noBundle ? ["--no-bundle"] : []),
  ],
  { stdio: "inherit" },
);
const release = "src-tauri/target/release";
const metadata: PackageManifestMetadata = {
  product: "Corax",
  identifier: "ai.corax.desktop",
  version: CORAX_VERSION,
  protocolVersion: CORAX_PROTOCOL_VERSION,
  platform: process.platform,
  arch: process.arch,
};
const runtimeAssets = [
  "runtime/runner.mjs",
  "runtime/keyring.node",
  "runtime/KEYRING-LICENSE.txt",
  "runtime/KEYRING-THIRD-PARTY.md",
  "runtime/runtime.json",
  windows ? "runtime/node.exe" : "runtime/node",
  "runtime/NODE-LICENSE.txt",
  "runtime/WS-LICENSE.txt",
  "runtime/CLAUDE-AGENT-SDK-LICENSE.md",
  "runtime/BABEL-PARSER-LICENSE.txt",
];
function preflightPackage(
  root: string,
  assets: readonly string[],
  manifestLocation?: string,
  preSignAssets: readonly string[] = [],
): { manifest: PackageManifest; path: string; sha256: string } {
  const manifest = buildPackageManifest({
    ...metadata,
    root,
    assets,
    preSignAssets,
  });
  const written = writePackageManifest(root, manifest, manifestLocation);
  validatePackageManifest(root, manifest, metadata, assets);
  console.log(
    `package-preflight: ${JSON.stringify({
      path: written.path,
      sha256: written.sha256,
      assets: manifest.assets.length,
      version: manifest.version,
      platform: manifest.platform,
      arch: manifest.arch,
    })}`,
  );
  return { manifest, ...written };
}
if (!noBundle && windows) {
  const dest = mkdtempSync(join(release, "Corax-portable-"));
  mkdirSync(join(dest, "runtime"));
  copyFileSync(join(release, "corax-desktop.exe"), join(dest, "Corax.exe"));
  for (const asset of runtimeAssets)
    copyFileSync(
      join("src-tauri/target/runtime", asset.slice("runtime/".length)),
      join(dest, asset),
    );
  preflightPackage(dest, ["Corax.exe", ...runtimeAssets]);
  validateRuntimeMetadata(dest, metadata, "runtime/runtime.json");
  console.log(dest);
} else if (!noBundle) {
  const app = join(release, "bundle/macos/Corax.app");
  const assets = MACOS_PACKAGE_ASSETS;
  const result = preflightPackage(
    app,
    assets,
    "Contents/Resources/asset-manifest.json",
    ["Contents/MacOS/corax-desktop"],
  );
  validateRuntimeMetadata(
    app,
    metadata,
    "Contents/Resources/runtime/runtime.json",
  );
  execFileSync(
    "/usr/bin/codesign",
    ["--force", "--sign", resolveAppleSigningIdentity(), app],
    { stdio: "inherit" },
  );
  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", app], {
    stdio: "inherit",
  });
  validatePackageManifest(
    app,
    JSON.parse(readFileSync(result.path, "utf8")),
    metadata,
    assets,
    "post-sign",
  );
  validateRuntimeMetadata(
    app,
    metadata,
    "Contents/Resources/runtime/runtime.json",
  );
}
