import { realpathSync } from "node:fs";
import { basename, resolve } from "node:path";
import {
  MACOS_PACKAGE_ASSETS,
  readPackageManifest,
  validatePackageManifest,
  validateRuntimeMetadata,
  type PackageManifestMetadata,
} from "./package-preflight.js";

function macosAppRoot(runtime: string): string | undefined {
  const appRoot = resolve(runtime, "..", "..", "..");
  if (
    basename(appRoot).endsWith(".app") &&
    resolve(appRoot, "Contents", "Resources", "runtime") === runtime
  )
    return appRoot;
  return undefined;
}

/** Validate recognizable macOS bundles before copying or starting runtime. */
export function validateMacosRuntimePackage(
  source: string,
  expected: PackageManifestMetadata,
): boolean {
  const runtime = resolve(source);
  const appRoot = macosAppRoot(runtime) ?? macosAppRoot(realpathSync(runtime));
  if (!appRoot) return false;
  const value = readPackageManifest(
    appRoot,
    "Contents/Resources/asset-manifest.json",
  );
  validatePackageManifest(
    appRoot,
    value,
    expected,
    MACOS_PACKAGE_ASSETS,
    "post-sign",
  );
  validateRuntimeMetadata(
    appRoot,
    expected,
    "Contents/Resources/runtime/runtime.json",
  );
  return true;
}
