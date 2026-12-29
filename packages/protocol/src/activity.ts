export const MAX_ACTIVITY_COMMAND_BYTES = 2048;
export const MAX_ACTIVITY_OUTPUT_BYTES = 8192;
export const MAX_ACTIVITY_FILES = 16;
export const MAX_ACTIVITY_PATH_BYTES = 512;
export const MAX_ACTIVITY_APP_NAME_BYTES = 96;

export type ActivityStatus = "running" | "completed" | "failed" | "declined";
export type ActivityChange = {
  operation: "add" | "update" | "delete" | "move";
  path: string | null;
};
export type ActivityItem =
  | {
      kind: "command";
      status: ActivityStatus;
      command: string;
      exitCode: number | null;
      truncated: boolean;
    }
  | {
      kind: "file";
      status: ActivityStatus;
      changes: ActivityChange[];
      truncated: boolean;
    }
  | { kind: "mcp_tool"; status: ActivityStatus }
  | {
      kind: "computer_use";
      status: ActivityStatus;
      appName: string | null;
    }
  | { kind: "output"; delta: string; truncated: boolean }
  | { kind: "diagnostic"; code: "activity_limit" };

function bounded(value: unknown, bytes: number): value is string {
  return (
    typeof value === "string" &&
    value.length <= bytes &&
    new TextEncoder().encode(value).byteLength <= bytes
  );
}

function isChange(value: unknown): value is ActivityChange {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { path, operation } = value as Record<string, unknown>;
  return (
    Object.keys(value).length === 2 &&
    (operation === "add" ||
      operation === "update" ||
      operation === "delete" ||
      operation === "move") &&
    (path === null ||
      (bounded(path, MAX_ACTIVITY_PATH_BYTES) &&
        !!path &&
        !/^(?:\/|[a-z]:)|\\|(?:^|\/)\.\.(?:\/|$)/i.test(path)))
  );
}

export function isActivityItem(value: unknown): value is ActivityItem {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  const count = Object.keys(item).length;
  if (item.kind === "diagnostic")
    return count === 2 && item.code === "activity_limit";
  if (item.kind === "output")
    return (
      count === 3 &&
      bounded(item.delta, MAX_ACTIVITY_OUTPUT_BYTES) &&
      typeof item.truncated === "boolean" &&
      (item.truncated || !!item.delta)
    );
  if (
    item.status !== "running" &&
    item.status !== "completed" &&
    item.status !== "failed" &&
    item.status !== "declined"
  )
    return false;
  if (item.kind === "mcp_tool") return count === 2;
  if (item.kind === "computer_use")
    return (
      count === 3 &&
      (item.appName === null ||
        (bounded(item.appName, MAX_ACTIVITY_APP_NAME_BYTES) &&
          !!item.appName &&
          !/\p{Cc}/u.test(item.appName)))
    );
  if (item.kind === "command")
    return (
      count === 5 &&
      typeof item.truncated === "boolean" &&
      bounded(item.command, MAX_ACTIVITY_COMMAND_BYTES) &&
      !!item.command &&
      (item.exitCode === null ||
        (item.status !== "running" &&
          Number.isSafeInteger(item.exitCode) &&
          Number(item.exitCode) >= -2147483648 &&
          Number(item.exitCode) <= 2147483647))
    );
  return (
    item.kind === "file" &&
    count === 4 &&
    typeof item.truncated === "boolean" &&
    Array.isArray(item.changes) &&
    item.changes.length <= MAX_ACTIVITY_FILES &&
    item.changes.every(isChange)
  );
}
