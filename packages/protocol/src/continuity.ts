import { isIdentifier } from "./identifier.js";
export type Continuation = "local" | "live" | "resume" | "rebuild" | "replay";
export type NativePreview = {
  nativeId: string;
  title: string;
  updatedAt: number;
};
export type ImportedHistory = {
  head: string;
  truncated: boolean;
  messages: { role: "user" | "assistant"; text: string }[];
};
export type RebuildPreview = { summary: string; digest: string };
export type ContinuityCommand =
  | { type: "history.native"; instanceId?: string }
  | { type: "history.native"; instanceId: string; sessionId: string }
  | {
      type: "history.import";
      nativeId: string;
      instanceId: string;
      sessionId: string;
      preview: NativePreview;
    }
  | {
      type: "history.import";
      nativeId: string;
      instanceId?: string;
      preview?: NativePreview;
    }
  | { type: "history.preview"; sessionId: string }
  | { type: "history.rebuild"; sessionId: string; digest: string };
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[a-zA-Z0-9_.:-]{1,128}$/.test(v);
const digest = (v: unknown) =>
  typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
function record(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function isNativePreview(p: unknown): p is NativePreview {
  return (
    record(p) &&
    Object.keys(p).length === 3 &&
    id(p.nativeId) &&
    typeof p.title === "string" &&
    p.title.length <= 160 &&
    Number.isSafeInteger(p.updatedAt) &&
    Number(p.updatedAt) >= 0 &&
    Number(p.updatedAt) <= 8640000000000
  );
}
export function isContinuityCommand(v: unknown): v is ContinuityCommand {
  if (!record(v)) return false;
  const size = Object.keys(v).length;
  switch (v.type) {
    case "history.native":
      return (
        size === 1 ||
        (id(v.instanceId) && (size === 2 || (size === 3 && id(v.sessionId))))
      );
    case "history.import":
      if (!id(v.nativeId)) return false;
      if (size === 2) return true;
      if (!id(v.instanceId)) return false;
      if (size === 3) return true;
      return (
        (size === 4 || (size === 5 && id(v.sessionId))) &&
        isNativePreview(v.preview) &&
        v.preview.nativeId === v.nativeId
      );
    case "history.preview":
      return size === 2 && id(v.sessionId);
    case "history.rebuild":
      return size === 3 && id(v.sessionId) && digest(v.digest);
    default:
      return false;
  }
}
export function isImportedHistory(v: unknown): v is ImportedHistory {
  return (
    record(v) &&
    Object.keys(v).length === 3 &&
    id(v.head) &&
    typeof v.truncated === "boolean" &&
    Array.isArray(v.messages) &&
    v.messages.length <= 128 &&
    v.messages.every(
      (m: unknown) =>
        record(m) &&
        Object.keys(m).length === 2 &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.text === "string" &&
        m.text.length <= 8192,
    ) &&
    new TextEncoder().encode(JSON.stringify(v)).byteLength <= 96 * 1024
  );
}
// Binding metadata is only descriptive. It never grants native history access.
function validPersistence(v: Record<string, unknown>) {
  const mode = v.nativePersistence;
  if (
    v.ok !== true ||
    !id(v.sessionId) ||
    !id(v.threadId) ||
    !["legacy", "temporary", "persistent"].some((value) => value === mode) ||
    Object.keys(v).some(
      (key) =>
        ![
          "version",
          "kind",
          "requestId",
          "ok",
          "sessionId",
          "threadId",
          "status",
          "continuation",
          "readOnly",
          "nativePersistence",
        ].includes(key),
    )
  )
    return false;
  if (v.continuation === undefined)
    return (
      v.status === undefined && v.readOnly === undefined && mode !== "legacy"
    );
  if (v.continuation === "live") return mode !== "legacy";
  return v.continuation !== "resume" || mode === "persistent";
}
export function validContinuityResult(v: Record<string, unknown>): boolean {
  if (v.nativePersistence !== undefined && !validPersistence(v)) return false;
  if (
    v.continuation !== undefined &&
    (!v.ok ||
      !id(v.sessionId) ||
      !["local", "live", "resume", "rebuild", "replay"].some(
        (k) => k === v.continuation,
      ) ||
      v.readOnly !==
        (v.continuation === "replay" || v.continuation === "rebuild"))
  )
    return false;
  if (
    v.rebuildPending !== undefined &&
    (v.rebuildPending !== true ||
      v.continuation !== "replay" ||
      !id(v.threadId) ||
      Object.keys(v).some(
        (key) =>
          ![
            "version",
            "kind",
            "requestId",
            "ok",
            "sessionId",
            "threadId",
            "status",
            "readOnly",
            "continuation",
            "rebuildPending",
          ].includes(key),
      ))
  )
    return false;
  if (
    v.rebuild !== undefined &&
    (!v.ok ||
      !id(v.sessionId) ||
      !record(v.rebuild) ||
      Object.keys(v.rebuild).length !== 2 ||
      !digest(v.rebuild.digest) ||
      typeof v.rebuild.summary !== "string" ||
      v.rebuild.summary.length > 8192)
  )
    return false;
  if (
    v.nativeHistoryTruncated !== undefined &&
    (typeof v.nativeHistoryTruncated !== "boolean" ||
      !Array.isArray(v.nativeHistory))
  )
    return false;
  if (
    v.nativeHistory !== undefined &&
    (!v.ok ||
      !Array.isArray(v.nativeHistory) ||
      v.nativeHistory.length > 100 ||
      new Set(
        v.nativeHistory.map((item: unknown) =>
          record(item) ? item.nativeId : undefined,
        ),
      ).size !== v.nativeHistory.length ||
      !v.nativeHistory.every(isNativePreview))
  )
    return false;
  return true;
}

// Legacy history_rebuilt events lack the two binding identifiers and remain replayable.
export type RebuiltHistory = RebuildPreview & {
  status: "idle";
  reason: "history_rebuilt";
  throughSeq: number;
  generation: number;
  nativeId?: string;
  instanceId?: string;
};
export function isRebuiltHistory(v: unknown): v is RebuiltHistory {
  if (
    !record(v) ||
    v.status !== "idle" ||
    v.reason !== "history_rebuilt" ||
    !Number.isSafeInteger(v.generation) ||
    Number(v.generation) < 2 ||
    !Number.isSafeInteger(v.throughSeq) ||
    Number(v.throughSeq) < 0 ||
    typeof v.summary !== "string" ||
    v.summary.length > 8000 ||
    !digest(v.digest)
  )
    return false;
  return (
    Object.keys(v).length === 6 ||
    (Object.keys(v).length === 8 && id(v.nativeId) && id(v.instanceId))
  );
}

export type StartOutcome =
  | {
      status: "idle";
      reason: "turn_rejected";
      messageId: string;
      code: "turn_rejected" | "codex_auth_required";
    }
  | {
      status: "start_unknown";
      reason: "turn_start_uncertain";
      messageId: string;
    };
export function isStartOutcome(v: unknown): v is StartOutcome {
  if (!record(v) || !isIdentifier(v.messageId)) return false;
  return (
    (v.reason === "turn_rejected" &&
      v.status === "idle" &&
      (v.code === "turn_rejected" || v.code === "codex_auth_required") &&
      Object.keys(v).length === 4) ||
    (v.reason === "turn_start_uncertain" &&
      v.status === "start_unknown" &&
      Object.keys(v).length === 3)
  );
}
