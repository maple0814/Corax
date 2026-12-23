import { CORAX_VERSION } from "@corax/protocol";
import {
  chmodSync,
  closeSync,
  existsSync,
  fsyncSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { isRecord } from "./sqlite-values.js";

export class DatabaseAssets {
  readonly receiptPath: string;
  constructor(private readonly path: string) {
    const parent = dirname(path);
    if (basename(dirname(parent)) === "data") {
      this.prepareOwnedDirectory(dirname(dirname(parent)));
      this.prepareOwnedDirectory(dirname(parent));
    }
    this.prepareOwnedDirectory(parent);
    this.receiptPath = join(parent, "asset-manifest.json");
    for (const file of [
      this.receiptPath,
      path,
      `${path}-wal`,
      `${path}-shm`,
      `${path}-journal`,
    ]) {
      const info = lstatSync(file, { throwIfNoEntry: false });
      if (info && (!info.isFile() || info.nlink !== 1))
        throw new Error("persistence_asset_not_regular");
    }
    this.prepareAssetReceipt();
    this.prepareDatabaseFile(path);
  }
  private prepareOwnedDirectory(path: string): void {
    try {
      mkdirSync(path, { recursive: true, mode: 0o700 });
      const info = lstatSync(path);
      if (info.isSymbolicLink() || !info.isDirectory())
        throw new Error("persistence directory is not a real directory");
      chmodSync(path, 0o700);
    } catch (error) {
      throw new Error("persistence_directory_unavailable", { cause: error });
    }
  }

  private prepareAssetReceipt(): void {
    const workspaceId = basename(dirname(this.path));
    const expectedAssets = [
      { assetType: "sqlite_database", locator: this.path },
      { assetType: "sqlite_wal", locator: `${this.path}-wal` },
      { assetType: "sqlite_shm", locator: `${this.path}-shm` },
    ];
    if (existsSync(this.receiptPath)) {
      const info = lstatSync(this.receiptPath);
      if (info.isSymbolicLink() || !info.isFile())
        throw new Error("persistence asset receipt is not a regular file");
      let receipt: unknown;
      try {
        receipt = JSON.parse(readFileSync(this.receiptPath, "utf8")) as unknown;
      } catch (error) {
        throw new Error("persistence asset receipt is unreadable", {
          cause: error,
        });
      }
      if (!isRecord(receipt))
        throw new Error("persistence_asset_receipt_identity_mismatch");
      const receiptAssets = receipt.assets;
      if (
        receipt.schemaVersion !== 1 ||
        receipt.workspaceId !== workspaceId ||
        receipt.owner !== "user_data" ||
        receipt.userData !== true ||
        !Array.isArray(receiptAssets) ||
        receiptAssets.length !== expectedAssets.length ||
        expectedAssets.some(
          (asset) =>
            !receiptAssets.some(
              (current: unknown) =>
                isRecord(current) &&
                current.assetType === asset.assetType &&
                current.locator === asset.locator,
            ),
        )
      )
        throw new Error("persistence_asset_receipt_identity_mismatch");
      chmodSync(this.receiptPath, 0o600);
      return;
    }
    if (
      existsSync(this.path) ||
      existsSync(`${this.path}-wal`) ||
      existsSync(`${this.path}-shm`)
    )
      throw new Error("persistence_unregistered_database_exists");
    this.writeAssetReceipt("planned", expectedAssets);
  }

  writeAssetReceipt(
    status: "planned" | "created",
    assets?: Array<{ assetType: string; locator: string }>,
  ): void {
    const workspaceId = basename(dirname(this.path));
    const registeredAssets = assets ?? [
      { assetType: "sqlite_database", locator: this.path },
      { assetType: "sqlite_wal", locator: `${this.path}-wal` },
      { assetType: "sqlite_shm", locator: `${this.path}-shm` },
    ];
    const receipt = {
      schemaVersion: 1,
      workspaceId,
      createdBy: `corax/${CORAX_VERSION}`,
      owner: "user_data",
      userData: true,
      secretBearing: false,
      updatedAt: new Date().toISOString(),
      assets: registeredAssets.map((asset) => ({
        ...asset,
        status,
        cleanupPolicy: "retain_until_user_data_delete",
      })),
    };
    const temporary = `${this.receiptPath}.${process.pid}.tmp`;
    let fd: number | undefined;
    let created = false;
    try {
      fd = openSync(temporary, "wx", 0o600);
      created = true;
      writeFileSync(fd, `${JSON.stringify(receipt, null, 2)}\n`, "utf8");
      fsyncSync(fd);
      closeSync(fd);
      fd = undefined;
      renameSync(temporary, this.receiptPath);
    } catch (error) {
      if (fd !== undefined) closeSync(fd);
      if (created) {
        try {
          unlinkSync(temporary);
        } catch {
          // Preserve the original receipt write error.
        }
      }
      throw new Error("persistence_asset_receipt_write_failed", {
        cause: error,
      });
    }
  }

  private prepareDatabaseFile(path: string): void {
    try {
      const info = lstatSync(path);
      if (info.isSymbolicLink() || !info.isFile())
        throw new Error("persistence database is not a regular file");
      chmodSync(path, 0o600);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      let fd: number | undefined;
      try {
        fd = openSync(path, "wx", 0o600);
        closeSync(fd);
      } catch (createError) {
        if (fd !== undefined) closeSync(fd);
        if ((createError as NodeJS.ErrnoException).code !== "EEXIST")
          throw createError;
        const info = lstatSync(path);
        if (info.isSymbolicLink() || !info.isFile())
          throw new Error("persistence database is not a regular file", {
            cause: createError,
          });
      }
      chmodSync(path, 0o600);
    }
  }
}
