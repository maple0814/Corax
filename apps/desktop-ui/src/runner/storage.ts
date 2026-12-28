import type { StorageInfo, StorageClearResult } from "@corax/protocol";
import type { CoraxRunnerClient } from "./client.js";

export type StorageApi = {
  instance: string;
  read: () => Promise<StorageInfo>;
  clear?: () => Promise<StorageClearResult>;
};

export function storageApi(
  runner: CoraxRunnerClient,
  workspace: string,
  instance: string,
  ready: boolean,
): StorageApi | undefined {
  if (runner.workspace !== workspace || runner.instanceId !== instance) return;
  const connected = runner.connectionGuard();
  return {
    instance,
    async read() {
      if (!connected()) throw new Error("storage_unavailable");
      const result = await runner.command({ type: "storage.info" });
      if (!connected() || !result.ok || !result.storage)
        throw new Error("storage_unavailable");
      return result.storage;
    },
    clear: ready
      ? async () => {
          if (!connected()) throw new Error("storage_unavailable");
          const result = await runner.command({
            type: "storage.clear",
            scope: "runtime_cache",
          });
          if (!connected() || !result.ok || !result.storageClear)
            throw new Error(
              result.error?.code === "storage_busy"
                ? "storage_busy"
                : "storage_clear_failed",
            );
          return result.storageClear;
        }
      : undefined,
  };
}
