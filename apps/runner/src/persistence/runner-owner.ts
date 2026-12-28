import {
  isProcessAlive,
  isRecord,
  text,
  MAX_PERSISTED_JSON_BYTES,
  type SqlRow,
} from "./sqlite-values.js";

function processId(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

// Observation only. PID reuse or inaccessible processes keep recovery closed.
export function assertRunnerStopped(row: SqlRow): void {
  let identity: unknown;
  try {
    const json = text(row, "identity_json");
    if (Buffer.byteLength(json) > MAX_PERSISTED_JSON_BYTES) throw new Error();
    identity = JSON.parse(json);
  } catch {
    throw new Error("persistence_runner_identity_unknown");
  }
  if (!isRecord(identity))
    throw new Error("persistence_runner_identity_unknown");
  const owner = row.runner_pid ?? identity.runnerPid ?? identity.pid;
  if (!processId(owner)) throw new Error("persistence_runner_identity_unknown");
  if (isProcessAlive(owner))
    throw new Error("persistence_runner_already_active");
  if (
    identity.nativeStage === "spawning" ||
    (identity.nativeStage !== undefined && identity.nativeStage !== "spawned")
  )
    throw new Error("persistence_native_process_unknown");
  if (identity.pid === undefined) {
    if (identity.nativeStage === "spawned")
      throw new Error("persistence_native_process_unknown");
    return;
  }
  if (!processId(identity.pid) || identity.pid < 2)
    throw new Error("persistence_native_process_unknown");
  if (isProcessAlive(identity.pid))
    throw new Error("persistence_native_process_active");
  const group = identity.processGroupId;
  if (group === undefined || group === null) {
    if (identity.nativeStage === "spawned" && process.platform !== "win32")
      throw new Error("persistence_native_process_unknown");
    return;
  }
  if (process.platform === "win32" || !processId(group) || group < 2)
    throw new Error("persistence_native_process_unknown");
  if (isProcessAlive(-group))
    throw new Error("persistence_native_process_active");
}
