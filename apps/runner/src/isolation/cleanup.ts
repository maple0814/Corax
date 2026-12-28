import {
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  rmdirSync,
  unlinkSync,
  writeSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import {
  managedCoraxDir,
  type DevInstance,
  type InstanceManifest,
} from "./manifest.js";

type ManifestCheck =
  { ok: true; manifest: InstanceManifest } | { ok: false; reason: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readOwnedManifest(instance: DevInstance): ManifestCheck {
  try {
    const value: unknown = JSON.parse(
      readFileSync(instance.manifestPath, "utf8"),
    );
    if (!isRecord(value) || value.schemaVersion !== 1)
      return { ok: false, reason: "manifest schema is not recognized" };
    if (
      value.instanceId !== instance.manifest.instanceId ||
      value.instanceDir !== instance.manifest.instanceDir
    ) {
      return { ok: false, reason: "manifest identity changed" };
    }
    if (!Array.isArray(value.assets))
      return { ok: false, reason: "manifest asset list is missing" };
    if (!isDeepStrictEqual(value, instance.manifest))
      return { ok: false, reason: "manifest receipt changed" };
    const manifest = instance.manifest;
    const instanceDirectoryId = `${manifest.instanceId}:instance-dir`;
    const unresolved = manifest.assets.filter(
      (asset) =>
        asset.assetId !== instanceDirectoryId &&
        !(
          manifest.mode === "desktop" &&
          asset.assetId === `${manifest.instanceId}:runner` &&
          asset.assetType === "runner_process" &&
          asset.expectedIdentity?.pid === process.pid &&
          asset.expectedIdentity.executable === process.execPath
        ) &&
        asset.owner !== "user_data" &&
        (asset.status === "created" || asset.status === "failed"),
    );
    if (unresolved.length > 0) {
      return {
        ok: false,
        reason: `assets still require cleanup: ${unresolved.map((asset) => asset.assetId).join(", ")}`,
      };
    }
    return { ok: true, manifest };
  } catch {
    return { ok: false, reason: "manifest is missing or unreadable" };
  }
}

function validateDirectory(path: string): boolean {
  if (!existsSync(path)) return false;
  const info = lstatSync(path);
  if (info.isSymbolicLink() || !info.isDirectory())
    throw new Error(`managed path is not a real directory: ${path}`);
  return true;
}

function restoreManifest(instance: DevInstance, content: string): void {
  try {
    const fd = openSync(instance.manifestPath, "wx", 0o600);
    try {
      writeSync(fd, content, undefined, "utf8");
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
  } catch {
    // The caller still reports cleanup as incomplete if the evidence cannot be restored.
  }
}

export function cleanupDevInstance(instance: DevInstance): {
  removed: boolean;
  retained: string[];
} {
  const coraxDir = managedCoraxDir(
    instance.projectRoot,
    instance.manifest.mode,
  );
  const expectedDir = join(
    coraxDir,
    instance.manifest.mode === "desktop" ? "instances" : "dev",
    instance.manifest.instanceId,
  );
  const expectedManifest = join(expectedDir, "manifest.json");
  const instanceDir = resolve(instance.manifest.instanceDir);
  const manifestPath = resolve(instance.manifestPath);
  const retained: string[] = [];

  if (
    instanceDir !== resolve(expectedDir) ||
    basename(instanceDir) !== instance.manifest.instanceId ||
    manifestPath !== resolve(expectedManifest)
  ) {
    return {
      removed: false,
      retained: ["instance identity or managed path does not match"],
    };
  }

  try {
    const devDir = join(
      coraxDir,
      instance.manifest.mode === "desktop" ? "instances" : "dev",
    );
    if (
      !validateDirectory(coraxDir) ||
      !validateDirectory(devDir) ||
      !validateDirectory(instanceDir)
    ) {
      return { removed: true, retained: [] };
    }
    const manifestInfo = lstatSync(manifestPath);
    if (manifestInfo.isSymbolicLink() || !manifestInfo.isFile()) {
      return {
        removed: false,
        retained: ["manifest identity is not a regular file"],
      };
    }
    const originalManifest = readFileSync(manifestPath, "utf8");
    const checked = readOwnedManifest(instance);
    if (!checked.ok) return { removed: false, retained: [checked.reason] };

    const unknownFiles = readdirSync(instanceDir).filter(
      (name) => name !== "manifest.json",
    );
    if (unknownFiles.length > 0) {
      return {
        removed: false,
        retained: [`unregistered instance files: ${unknownFiles.join(", ")}`],
      };
    }

    unlinkSync(manifestPath);
    try {
      rmdirSync(instanceDir);
    } catch {
      restoreManifest(instance, originalManifest);
      return { removed: false, retained: [instanceDir] };
    }

    if (instance.createdDevDir && existsSync(devDir)) {
      try {
        if (readdirSync(devDir).length === 0) rmdirSync(devDir);
      } catch {
        retained.push(devDir);
      }
    }
    if (instance.createdCoraxDir && existsSync(coraxDir)) {
      try {
        if (readdirSync(coraxDir).length === 0) rmdirSync(coraxDir);
      } catch {
        retained.push(coraxDir);
      }
    }
  } catch (error) {
    retained.push(error instanceof Error ? error.message : "cleanup failed");
  }

  return { removed: retained.length === 0, retained };
}
