export type StorageLocationKind =
  "history" | "memory" | "providers" | "extensions";

export type StorageLocation = {
  kind: StorageLocationKind;
  path: string;
  bytes: number;
  available: boolean;
};

export type RuntimeCacheInfo = {
  entries: number;
  bytes: number;
  clearable: boolean;
};

export type StorageInfo = {
  locations: StorageLocation[];
  runtimeCache: RuntimeCacheInfo;
};

export type StorageClearScope = "runtime_cache";

export type StorageClearResult = {
  scope: StorageClearScope;
  entries: number;
  bytes: number;
};

const locationKinds = new Set<StorageLocationKind>([
  "history",
  "memory",
  "providers",
  "extensions",
]);

function boundedPath(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 4096 &&
    !value.includes("\0") &&
    (/^\//.test(value) ||
      /^[a-z]:[\\/]/i.test(value) ||
      /^\\\\[^\\]+\\[^\\]+\\/.test(value))
  );
}

function boundedBytes(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isStorageInfo(value: unknown): value is StorageInfo {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (
    Object.keys(candidate).length !== 2 ||
    !Array.isArray(candidate.locations) ||
    candidate.locations.length !== locationKinds.size
  )
    return false;
  if (!candidate.runtimeCache || typeof candidate.runtimeCache !== "object")
    return false;
  const cache = candidate.runtimeCache as Record<string, unknown>;
  if (
    !boundedBytes(cache.entries) ||
    !boundedBytes(cache.bytes) ||
    typeof cache.clearable !== "boolean" ||
    Object.keys(cache).length !== 3
  )
    return false;
  const kinds = new Set<StorageLocationKind>();
  for (const item of candidate.locations) {
    if (!item || typeof item !== "object") return false;
    const location = item as Record<string, unknown>;
    if (
      Object.keys(location).length !== 4 ||
      typeof location.kind !== "string" ||
      !locationKinds.has(location.kind as StorageLocationKind) ||
      kinds.has(location.kind as StorageLocationKind) ||
      !boundedPath(location.path) ||
      !boundedBytes(location.bytes) ||
      typeof location.available !== "boolean"
    )
      return false;
    kinds.add(location.kind as StorageLocationKind);
  }
  return kinds.size === locationKinds.size;
}

export function isStorageClearResult(
  value: unknown,
): value is StorageClearResult {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    Object.keys(candidate).length === 3 &&
    candidate.scope === "runtime_cache" &&
    boundedBytes(candidate.entries) &&
    boundedBytes(candidate.bytes)
  );
}
