export type SqlRow = Record<string, unknown>;

export const MAX_PERSISTED_JSON_BYTES = 128 * 1024;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function boundedJson(value: unknown, label: string): string {
  const json = JSON.stringify(value);
  if (
    !json ||
    new TextEncoder().encode(json).byteLength > MAX_PERSISTED_JSON_BYTES
  )
    throw new Error(`persistence_${label}_too_large`);
  return json;
}

export function text(row: SqlRow, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new Error(`persistence_invalid_${key}`);
  return value;
}

export function optionalText(row: SqlRow, key: string): string | undefined {
  const value = row[key];
  return value === null || value === undefined ? undefined : text(row, key);
}

export function integer(row: SqlRow, key: string): number {
  const value = row[key];
  if (typeof value !== "number" || !Number.isSafeInteger(value))
    throw new Error(`persistence_invalid_${key}`);
  return value;
}

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return false;
    if (code === "EPERM") return true;
    throw new Error("persistence_runner_identity_unverifiable", {
      cause: error,
    });
  }
}
