import { lstatSync } from "node:fs";
import { dirname, join } from "node:path";
import { memoryPath } from "../memory/store.js";
import type {
  RuntimeCacheInfo,
  StorageInfo,
  StorageLocation,
  StorageLocationKind,
} from "@corax/protocol";

function fileBytes(path: string): number | undefined {
  try {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat?.isFile()) return stat.size;
  } catch {
    // The UI reports an unavailable location without exposing filesystem errors.
  }
  return undefined;
}

function location(kind: StorageLocationKind, path: string): StorageLocation {
  const main = fileBytes(path);
  const bytes = ["-wal", "-shm", "-journal"].reduce(
    (total, suffix) => total + (fileBytes(path + suffix) ?? 0),
    main ?? 0,
  );
  return { kind, path, bytes, available: main !== undefined };
}

export function inspectStorage(
  history: string,
  settingsHistory: string,
  runtimeCache: RuntimeCacheInfo,
  providerSettings = join(
    dirname(settingsHistory),
    "providers",
    "settings.sqlite",
  ),
): StorageInfo {
  const base = dirname(settingsHistory);
  return {
    locations: [
      location("history", history),
      location("memory", memoryPath(settingsHistory)),
      location("providers", providerSettings),
      location("extensions", join(base, "extensions", "registry.sqlite")),
    ],
    runtimeCache,
  };
}
