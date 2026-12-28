import {
  closeSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  realpathSync,
  readdirSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { basename, dirname, join, resolve } from "node:path";

export type AssetOwner = "corax_owned" | "shared" | "external" | "user_data";

export type AssetRecord = {
  assetId: string;
  assetType: string;
  scope: "app" | "user" | "workspace" | "system" | "remote";
  locator: string;
  createdBy: string;
  createdAt: string;
  owner: AssetOwner;
  creationIntentId: string;
  expectedIdentity?: Record<string, string | number | null>;
  permissions?: string;
  dependencies: string[];
  cleanupPolicy: string;
  userData: boolean;
  secretBearing: boolean;
  status: "planned" | "created" | "removed" | "failed";
};

export type InstanceManifest = {
  schemaVersion: 1;
  instanceId: string;
  coraxVersion: string;
  mode: "dev-isolated" | "desktop";
  workspace: string;
  instanceDir: string;
  createdAt: string;
  assets: AssetRecord[];
};

export type DevInstance = {
  projectRoot: string;
  manifestPath: string;
  manifest: InstanceManifest;
  createdCoraxDir: boolean;
  createdDevDir: boolean;
};

const INSTANCE_ID_PATTERN = /^dev-[A-Za-z0-9-]{1,96}$/;

export function isValidInstanceId(value: string): boolean {
  return INSTANCE_ID_PATTERN.test(value);
}

/** Desktop release projectRoot is already ~/.corax. Dev project roots keep
 * the historical <projectRoot>/.corax layout. */
export function managedCoraxDir(
  projectRoot: string,
  mode: InstanceManifest["mode"] = "dev-isolated",
): string {
  const resolved = resolve(projectRoot);
  return mode === "desktop" && basename(resolved) === ".corax"
    ? resolved
    : join(resolved, ".corax");
}

function atomicWriteJson(path: string, value: unknown): void {
  const tempPath = `${path}.${process.pid}.tmp`;
  const content = `${JSON.stringify(value, null, 2)}\n`;
  let fd: number | undefined;
  let created = false;
  try {
    fd = openSync(tempPath, "wx", 0o600);
    created = true;
    writeFileSync(fd, content, "utf8");
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(tempPath, path);
  } catch (error) {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        /* Retain the original write failure. */
      }
    }
    try {
      if (created) unlinkSync(tempPath);
    } catch {
      /* Preserve the original manifest write error. */
    }
    throw error;
  }
}

function newInstanceId(): string {
  const stamp = new Date().toISOString().replaceAll(/[-:.TZ]/g, "");
  return `dev-${stamp}-${process.pid}`;
}

export function createDevInstance(options: {
  projectRoot: string;
  workspace: string;
  coraxVersion: string;
  instanceId?: string;
  mode?: InstanceManifest["mode"];
}): DevInstance {
  const projectRoot = realpathSync(options.projectRoot);
  if (!statSync(projectRoot).isDirectory())
    throw new Error("project root must be a directory");
  const desktop = options.mode === "desktop";
  const coraxDir = managedCoraxDir(projectRoot, options.mode);
  const devDir = join(coraxDir, desktop ? "instances" : "dev");
  const instanceId = options.instanceId ?? newInstanceId();
  if (
    desktop
      ? !/^app-[a-f0-9]{32}$/.test(instanceId)
      : !isValidInstanceId(instanceId)
  )
    throw new Error("invalid Corax instance id");
  const instanceDir = join(devDir, instanceId);
  if (
    resolve(dirname(instanceDir)) !== resolve(devDir) ||
    basename(instanceDir) !== instanceId
  ) {
    throw new Error("Corax instance directory escaped its managed root");
  }

  const createdCoraxDir = createOrValidateDirectory(coraxDir);
  let createdDevDir = false;
  try {
    createdDevDir = createOrValidateDirectory(devDir);
    mkdirSync(instanceDir, { mode: 0o700 });
  } catch (error) {
    if (createdDevDir) {
      try {
        rmdirSync(devDir);
      } catch {
        /* Retain a directory that changed during creation. */
      }
    }
    if (createdCoraxDir) {
      try {
        rmdirSync(coraxDir);
      } catch {
        /* Retain a directory that changed during creation. */
      }
    }
    throw error;
  }

  const manifest: InstanceManifest = {
    schemaVersion: 1,
    instanceId,
    coraxVersion: options.coraxVersion,
    mode: options.mode ?? "dev-isolated",
    workspace: options.workspace,
    instanceDir,
    createdAt: new Date().toISOString(),
    assets: [
      {
        assetId: `${instanceId}:instance-dir`,
        assetType: "temporary_directory",
        scope: "app",
        locator: instanceDir,
        createdBy: `corax/${options.coraxVersion}`,
        createdAt: new Date().toISOString(),
        owner: "corax_owned",
        creationIntentId: `${instanceId}:bootstrap`,
        dependencies: [],
        cleanupPolicy: "remove_after_process_tree_is_stopped",
        userData: false,
        secretBearing: false,
        status: "created",
      },
    ],
  };
  if (desktop)
    manifest.assets.push({
      assetId: `${instanceId}:runner`,
      assetType: "runner_process",
      scope: "app",
      locator: `pid:${process.pid}`,
      createdBy: `corax/${options.coraxVersion}`,
      createdAt: manifest.createdAt,
      owner: "corax_owned",
      creationIntentId: `${instanceId}:bootstrap`,
      expectedIdentity: {
        pid: process.pid,
        executable: process.execPath,
        parentPid: process.ppid,
        startedAt: manifest.createdAt,
      },
      dependencies: [`${instanceId}:instance-dir`],
      cleanupPolicy: "supervisor_pipe_eof",
      userData: false,
      secretBearing: false,
      status: "created",
    });
  const manifestPath = join(instanceDir, "manifest.json");
  try {
    atomicWriteJson(manifestPath, manifest);
    return {
      projectRoot,
      manifestPath,
      manifest,
      createdCoraxDir,
      createdDevDir,
    };
  } catch (error) {
    try {
      rmdirSync(instanceDir);
    } catch {
      /* Retain any unexpected file in the instance directory. */
    }
    try {
      if (createdDevDir && readdirSync(devDir).length === 0) rmdirSync(devDir);
    } catch {
      /* Shared directory remains untouched. */
    }
    try {
      if (createdCoraxDir && readdirSync(coraxDir).length === 0)
        rmdirSync(coraxDir);
    } catch {
      /* Shared directory remains untouched. */
    }
    throw error;
  }
}

function createOrValidateDirectory(path: string): boolean {
  try {
    mkdirSync(path, { mode: 0o700 });
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    const info = lstatSync(path);
    if (info.isSymbolicLink() || !info.isDirectory())
      throw new Error(`managed directory is not a real directory: ${path}`, {
        cause: error,
      });
    return false;
  }
}

function assertReceipt(instance: DevInstance): void {
  if (
    realpathSync(instance.manifestPath) !== instance.manifestPath ||
    !lstatSync(instance.manifestPath).isFile() ||
    !isDeepStrictEqual(
      JSON.parse(readFileSync(instance.manifestPath, "utf8")),
      instance.manifest,
    )
  )
    throw new Error("manifest receipt changed");
}

export function retainFailure(
  instance: DevInstance,
  stage: "startup" | "shutdown" | "smoke",
): void {
  try {
    assertReceipt(instance);
    atomicWriteJson(instance.manifestPath, {
      ...instance.manifest,
      cleanupFailure: {
        stage,
        status: "PARTIAL",
        occurredAt: new Date().toISOString(),
      },
    });
  } catch {
    /* Never overwrite a replaced or unreadable manifest. */
  }
}

export function registerAsset(
  instance: DevInstance,
  asset: AssetRecord,
): DevInstance {
  const manifest = {
    ...instance.manifest,
    assets: [...instance.manifest.assets, asset],
  };
  assertReceipt(instance);
  atomicWriteJson(instance.manifestPath, manifest);
  return { ...instance, manifest };
}

export function updateAsset(
  instance: DevInstance,
  assetId: string,
  update: Partial<AssetRecord>,
): DevInstance {
  const assetIndex = instance.manifest.assets.findIndex(
    (asset) => asset.assetId === assetId,
  );
  if (assetIndex < 0) throw new Error(`asset is not registered: ${assetId}`);
  const assets = [...instance.manifest.assets];
  assets[assetIndex] = { ...assets[assetIndex], ...update };
  const manifest = { ...instance.manifest, assets };
  assertReceipt(instance);
  atomicWriteJson(instance.manifestPath, manifest);
  return { ...instance, manifest };
}
