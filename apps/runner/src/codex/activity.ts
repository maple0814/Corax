import { createHash } from "node:crypto";
import { isAbsolute, relative, resolve, sep } from "node:path";
import {
  isActivityItem,
  isIdentifier,
  MAX_ACTIVITY_APP_NAME_BYTES,
  MAX_ACTIVITY_COMMAND_BYTES,
  MAX_ACTIVITY_FILES,
  MAX_ACTIVITY_PATH_BYTES,
  testName,
  type ActivityChange,
} from "@corax/protocol";
import type { ActivityInput } from "../domain/activity/turn-activity.js";
import { activityText, previewBytes } from "../security/activity-text.js";
import { extractRecord, isRecord, type CodexNotification } from "./rpc.js";

// Activity paths are redacted. Only unwrap a known shell before redaction;
// a historic "[PATH]" preview cannot establish which executable was used.
function commandPreview(raw: string) {
  const wrapped =
    /^\/bin\/(?:zsh|bash|sh) -l?c '(node --test ([\w.-]+))'$/.exec(raw);
  const source = wrapped && testName(wrapped[2]) ? wrapped[1] : raw;
  const clean = activityText(source);
  // Removing control sequences must not manufacture a test receipt.
  return { clean, incomplete: clean !== source && /^node --test /.test(clean) };
}

function fileName(workspace: string, path: string): string | null {
  if (!path || path.length > 4096 || /\p{Cc}/u.test(path)) return null;
  const name = relative(workspace, resolve(workspace, path));
  if (!name || isAbsolute(name) || name === ".." || name.startsWith(`..${sep}`))
    return null;
  const safe = activityText(name.split(sep).join("/"));
  return safe &&
    !/^(?:[a-z]:|~\/)|\\/i.test(safe) &&
    Buffer.byteLength(safe) <= MAX_ACTIVITY_PATH_BYTES
    ? safe
    : null;
}

function decodeChanges(
  workspace: string,
  input: unknown[],
): ActivityChange[] | undefined {
  const changes: ActivityChange[] = [];
  for (const change of input.slice(0, MAX_ACTIVITY_FILES)) {
    if (!isRecord(change)) return;
    const kind = extractRecord(change, "kind");
    if (
      typeof change?.path !== "string" ||
      !kind ||
      (kind.type !== "add" && kind.type !== "update" && kind.type !== "delete")
    )
      return;
    const move = kind.type === "update" && typeof kind.move_path === "string";
    changes.push({
      operation: move ? "move" : kind.type,
      path: fileName(workspace, change.path),
    });
  }
  return changes;
}

export function isToolNotification({
  method,
  params,
}: CodexNotification): boolean {
  if (
    method === "item/commandExecution/outputDelta" ||
    method === "item/fileChange/outputDelta" ||
    method === "item/fileChange/patchUpdated"
  )
    return true;
  if (method !== "item/started" && method !== "item/completed") return false;
  const type = extractRecord(params, "item")?.type;
  return (
    type === "commandExecution" ||
    type === "fileChange" ||
    type === "mcpToolCall"
  );
}

function mcpStatus(item: Record<string, unknown>, method: string) {
  if (method === "item/started")
    return item.status === "inProgress" ? "running" : undefined;
  if (item.status === "completed") return "completed";
  if (item.status === "failed") return "failed";
  return;
}

function hasComputerUseSurface(item: Record<string, unknown>): boolean {
  const result = extractRecord(item, "result");
  const metadata = extractRecord(result, "_meta");
  const surface = extractRecord(metadata, "codex/toolSurface");
  return surface?.kind === "computerUse";
}

function computerUseAppName(item: Record<string, unknown>): string | null {
  if (!hasComputerUseSurface(item)) return null;
  const context = extractRecord(item, "appContext");
  if (typeof context?.appName !== "string") return null;
  const clean = previewBytes(
    activityText(context.appName.trim()),
    MAX_ACTIVITY_APP_NAME_BYTES,
  );
  return clean && !/\p{Cc}/u.test(clean) ? clean : null;
}

export function decodeActivity(
  { method, params }: CodexNotification,
  workspace: string,
): ActivityInput | undefined {
  if (method === "item/commandExecution/outputDelta") {
    if (
      isIdentifier(params.itemId) &&
      typeof params.delta === "string" &&
      params.delta
    )
      return { itemId: params.itemId, delta: params.delta };
    return;
  }
  if (method !== "item/started" && method !== "item/completed") return;
  const item = extractRecord(params, "item");
  if (
    !item ||
    !isIdentifier(item.id) ||
    (params.itemId !== undefined && params.itemId !== item.id)
  )
    return;
  if (item.type === "mcpToolCall") {
    const mcpToolStatus = mcpStatus(item, method);
    if (!mcpToolStatus) return;
    const tool =
      method === "item/completed" && hasComputerUseSurface(item)
        ? {
            kind: "computer_use",
            status: mcpToolStatus,
            appName: computerUseAppName(item),
          }
        : { kind: "mcp_tool", status: mcpToolStatus };
    if (isActivityItem(tool)) return { itemId: item.id, tool };
    return;
  }
  const status = item.status === "inProgress" ? "running" : item.status;
  if ((method === "item/started") !== (status === "running")) return;
  if (
    item.type === "commandExecution" &&
    typeof item.command === "string" &&
    item.command.trim()
  ) {
    const { clean, incomplete } = commandPreview(item.command);
    const command = previewBytes(clean, MAX_ACTIVITY_COMMAND_BYTES);
    const tool = {
      kind: "command",
      status,
      command,
      truncated: incomplete || clean !== command,
      exitCode: item.exitCode ?? null,
    };
    if (!isActivityItem(tool) || tool.kind !== "command") return;
    return {
      itemId: item.id,
      tool,
      commandKey: createHash("sha256").update(item.command).digest("hex"),
      aggregate:
        typeof item.aggregatedOutput === "string"
          ? item.aggregatedOutput
          : undefined,
    };
  }
  if (item.type === "fileChange" && Array.isArray(item.changes)) {
    const changes = decodeChanges(workspace, item.changes);
    const tool = {
      kind: "file",
      status,
      changes,
      truncated: item.changes.length > MAX_ACTIVITY_FILES,
    };
    if (isActivityItem(tool) && tool.kind === "file")
      return { itemId: item.id, tool };
  }
  return;
}
