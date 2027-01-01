import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

export const PACKAGE_MANIFEST_NAME = "asset-manifest.json";
const MACOS_PRE_SIGN_ASSET = "Contents/MacOS/corax-desktop";

/**
 * The assets that make up the macOS application bundle. Keep this list in the
 * preflight module so package creation and packaged-runtime startup consume
 * the same closed set.
 */
export const MACOS_PACKAGE_ASSETS = [
  "Contents/Info.plist",
  MACOS_PRE_SIGN_ASSET,
  "Contents/Resources/icon.icns",
  "Contents/Resources/runtime/runner.mjs",
  "Contents/Resources/runtime/keyring.node",
  "Contents/Resources/runtime/KEYRING-LICENSE.txt",
  "Contents/Resources/runtime/KEYRING-THIRD-PARTY.md",
  "Contents/Resources/runtime/runtime.json",
  "Contents/Resources/runtime/node",
  "Contents/Resources/runtime/NODE-LICENSE.txt",
  "Contents/Resources/runtime/WS-LICENSE.txt",
  "Contents/Resources/runtime/CLAUDE-AGENT-SDK-LICENSE.md",
  "Contents/Resources/runtime/BABEL-PARSER-LICENSE.txt",
] as const;

export type PackageAsset = {
  path: string;
  bytes: number;
  sha256: string;
  verification: "content" | "pre-sign";
};

export type PackageManifestMetadata = {
  product: "Corax";
  identifier: "ai.corax.desktop";
  version: string;
  protocolVersion: number;
  platform: string;
  arch: string;
};

export type PackageManifest = PackageManifestMetadata & {
  schemaVersion: 1;
  assets: PackageAsset[];
};

export type PackageManifestInput = PackageManifestMetadata & {
  root: string;
  assets: readonly string[];
  preSignAssets?: readonly string[];
};

export type PackageManifestPhase = "content" | "post-sign";

function fail(code: string): never {
  throw new Error(code);
}

function compareAssetPaths(a: PackageAsset, b: PackageAsset): number {
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

function assetPath(path: string): string {
  if (
    !path ||
    path.startsWith("/") ||
    path.includes("\\") ||
    path.split("/").some((part) => part === "" || part === "." || part === "..")
  )
    fail("package_asset_path_invalid");
  return path;
}

function rootPath(root: string): string {
  try {
    return realpathSync(resolve(root));
  } catch (error) {
    throw new Error("package_root_missing", { cause: error });
  }
}

function assetFile(root: string, path: string) {
  const normalized = assetPath(path);
  const rootReal = rootPath(root);
  const absolute = resolve(rootReal, ...normalized.split("/"));
  const relativePath = relative(rootReal, absolute);
  if (
    !relativePath ||
    relativePath.startsWith(`..${sep}`) ||
    relativePath === ".."
  )
    fail("package_asset_path_invalid");
  let stat;
  try {
    stat = lstatSync(absolute, { bigint: true });
  } catch (error) {
    throw new Error("package_asset_missing", { cause: error });
  }
  if (!stat.isFile() || stat.nlink !== 1n) fail("package_asset_invalid");
  try {
    if (realpathSync(absolute) !== absolute) fail("package_asset_invalid");
  } catch (error) {
    if (error instanceof Error && error.message === "package_asset_invalid")
      throw error;
    throw new Error("package_asset_invalid", { cause: error });
  }
  if (stat.size > BigInt(Number.MAX_SAFE_INTEGER))
    fail("package_asset_size_invalid");
  return { absolute, bytes: Number(stat.size) };
}

export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export function validateRuntimeMetadata(
  root: string,
  expected: PackageManifestMetadata,
  location: string,
): void {
  const file = assetFile(root, location);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(file.absolute, "utf8"));
  } catch (error) {
    throw new Error("package_runtime_metadata_invalid", { cause: error });
  }
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail("package_runtime_metadata_invalid");
  const record = value as Record<string, unknown>;
  if (
    typeof record.version !== "string" ||
    !Number.isSafeInteger(record.protocolVersion) ||
    typeof record.platform !== "string" ||
    typeof record.arch !== "string"
  )
    fail("package_runtime_metadata_invalid");
  if (
    record.version !== expected.version ||
    record.protocolVersion !== expected.protocolVersion ||
    record.platform !== expected.platform ||
    record.arch !== expected.arch
  )
    fail("package_runtime_metadata_mismatch");
}

function metadataMatches(
  manifest: PackageManifest,
  expected: PackageManifestMetadata,
) {
  if (manifest.product !== expected.product)
    fail("package_manifest_product_mismatch");
  if (manifest.identifier !== expected.identifier)
    fail("package_manifest_identifier_mismatch");
  if (manifest.version !== expected.version)
    fail("package_manifest_version_mismatch");
  if (manifest.protocolVersion !== expected.protocolVersion)
    fail("package_manifest_protocol_mismatch");
  if (manifest.platform !== expected.platform)
    fail("package_manifest_platform_mismatch");
  if (manifest.arch !== expected.arch) fail("package_manifest_arch_mismatch");
}

function validatePreSignAssets(
  platform: string,
  assets: readonly Pick<PackageAsset, "path" | "verification">[],
): void {
  for (const asset of assets) {
    if (
      asset.verification === "pre-sign" &&
      (platform !== "darwin" || asset.path !== MACOS_PRE_SIGN_ASSET)
    )
      fail("package_manifest_pre_sign_asset_invalid");
  }
}

export function buildPackageManifest(
  input: PackageManifestInput,
): PackageManifest {
  const paths = input.assets.map(assetPath);
  const preSign = new Set((input.preSignAssets ?? []).map(assetPath));
  if ([...preSign].some((path) => !paths.includes(path)))
    fail("package_manifest_pre_sign_asset_missing");
  validatePreSignAssets(
    input.platform,
    [...preSign].map((path) => ({
      path,
      verification: "pre-sign" as const,
    })),
  );
  if (new Set(paths).size !== paths.length)
    fail("package_manifest_duplicate_asset");
  const assets = [...paths]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((path) => {
      const file = assetFile(input.root, path);
      return {
        path,
        bytes: file.bytes,
        sha256: sha256File(file.absolute),
        verification: preSign.has(path)
          ? ("pre-sign" as const)
          : ("content" as const),
      };
    });
  return {
    schemaVersion: 1,
    product: input.product,
    identifier: input.identifier,
    version: input.version,
    protocolVersion: input.protocolVersion,
    platform: input.platform,
    arch: input.arch,
    assets,
  };
}

function manifestAsset(value: unknown): PackageAsset {
  const record = value as Record<string, unknown>;
  const bytes = record?.bytes;
  const sha256 = record?.sha256;
  const verification = record?.verification;
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    typeof record.path !== "string" ||
    !Number.isSafeInteger(bytes) ||
    (bytes as number) < 0 ||
    typeof sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(sha256) ||
    (verification !== "content" && verification !== "pre-sign")
  )
    fail("package_manifest_invalid");
  return {
    path: assetPath(record.path),
    bytes: bytes as number,
    sha256,
    verification,
  };
}

function checkedManifest(value: unknown): PackageManifest {
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail("package_manifest_invalid");
  const record = value as Record<string, unknown>;
  if (
    record.schemaVersion !== 1 ||
    record.product !== "Corax" ||
    record.identifier !== "ai.corax.desktop" ||
    typeof record.version !== "string" ||
    !Number.isSafeInteger(record.protocolVersion) ||
    typeof record.platform !== "string" ||
    typeof record.arch !== "string" ||
    !Array.isArray(record.assets)
  )
    fail("package_manifest_invalid");
  const assets = record.assets.map(manifestAsset);
  if (new Set(assets.map((asset) => asset.path)).size !== assets.length)
    fail("package_manifest_duplicate_asset");
  const sorted = [...assets].sort(compareAssetPaths);
  if (assets.some((asset, index) => asset.path !== sorted[index]?.path))
    fail("package_manifest_order_invalid");
  return {
    schemaVersion: 1,
    product: "Corax",
    identifier: "ai.corax.desktop",
    version: record.version as string,
    protocolVersion: record.protocolVersion as number,
    platform: record.platform as string,
    arch: record.arch as string,
    assets,
  };
}

export function validatePackageManifest(
  root: string,
  value: unknown,
  expected: PackageManifestMetadata,
  requiredAssets: readonly string[],
  phase: PackageManifestPhase = "content",
): PackageManifest {
  const manifest = checkedManifest(value);
  metadataMatches(manifest, expected);
  const required = requiredAssets.map(assetPath);
  if (new Set(required).size !== required.length)
    fail("package_manifest_duplicate_asset");
  const listed = new Set(manifest.assets.map((asset) => asset.path));
  for (const path of required) {
    if (!listed.has(path)) fail("package_asset_missing_from_manifest");
  }
  for (const path of listed) {
    if (!required.includes(path)) fail("package_manifest_unexpected_asset");
  }
  validatePreSignAssets(expected.platform, manifest.assets);
  for (const asset of manifest.assets) {
    const file = assetFile(root, asset.path);
    if (phase === "post-sign" && asset.verification === "pre-sign") continue;
    if (file.bytes !== asset.bytes) fail("package_asset_size_mismatch");
    if (sha256File(file.absolute) !== asset.sha256)
      fail("package_asset_digest_mismatch");
  }
  return manifest;
}

export function readPackageManifest(root: string, location: string): unknown {
  let file: ReturnType<typeof assetFile>;
  try {
    file = assetFile(root, location);
  } catch (error) {
    if (error instanceof Error && error.message === "package_asset_missing")
      throw new Error("package_manifest_missing", { cause: error });
    throw error;
  }
  if (file.bytes > 64 * 1024) fail("package_manifest_invalid");
  let contents: string;
  try {
    contents = readFileSync(file.absolute, "utf8");
  } catch (error) {
    throw new Error("package_manifest_unreadable", { cause: error });
  }
  if (Buffer.byteLength(contents, "utf8") > 64 * 1024)
    fail("package_manifest_invalid");
  try {
    return JSON.parse(contents) as unknown;
  } catch (error) {
    throw new Error("package_manifest_invalid", { cause: error });
  }
}

export function writePackageManifest(
  root: string,
  manifest: PackageManifest,
  location = PACKAGE_MANIFEST_NAME,
): { path: string; sha256: string } {
  const manifestPath = join(rootPath(root), ...assetPath(location).split("/"));
  const contents = `${JSON.stringify(manifest)}\n`;
  writeFileSync(manifestPath, contents, { mode: 0o644 });
  return { path: manifestPath, sha256: sha256File(manifestPath) };
}
