import { record } from "@corax/protocol";
export type RestartMode = "real" | "synthetic" | "active" | "unconfirmed";
export function usesOfflineTurns(
  mode: string,
): mode is "active" | "unconfirmed" {
  return mode === "active" || mode === "unconfirmed";
}
export type RestartMember = { pid: number; parent: number; stamp: string };
export function boundedRestartGroup(leader: number, members: RestartMember[]) {
  const first = members.find((member) => member.pid === leader);
  if (!first) throw new Error("restart_identity_unverified");
  return [first, ...members.filter((member) => member.pid !== leader)].slice(
    0,
    16,
  );
}
export type RestartFrame =
  | {
      version: 1;
      type: "ready";
      pid: number;
      port: number;
      group: RestartMember[];
      methods: number;
    }
  | { version: 1; type: "paused" }
  | { version: 1; type: "active"; token: string }
  | { version: 1; type: "allowed" }
  | { version: 1; type: "turn-request" }
  | { version: 1; type: "input-read" }
  | {
      version: 1;
      type: "rejected";
      spawns: 0;
      code: "persistence_native_process_active";
    }
  | { version: 1; type: "stopped"; methods: number; failed: boolean }
  | { version: 1; type: "failure" };
const pid = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 1 && v < 2 ** 31;
export function isRestartFrame(v: unknown): v is RestartFrame {
  if (!record(v) || v.version !== 1) return false;
  if (v.type === "active")
    return (
      Object.keys(v).length === 3 &&
      typeof v.token === "string" &&
      /^[a-f0-9]{48}$/.test(v.token)
    );
  if (
    v.type === "failure" ||
    v.type === "paused" ||
    v.type === "allowed" ||
    v.type === "input-read" ||
    v.type === "turn-request"
  )
    return Object.keys(v).length === 2;
  if (v.type === "rejected")
    return v.spawns === 0 && v.code === "persistence_native_process_active";
  const count =
    typeof v.methods === "number" &&
    Number.isInteger(v.methods) &&
    v.methods >= 1 &&
    v.methods <= 2;
  if (v.type === "stopped") return count && typeof v.failed === "boolean";
  return (
    v.type === "ready" &&
    pid(v.pid) &&
    pid(v.port) &&
    v.port <= 65535 &&
    count &&
    Array.isArray(v.group) &&
    v.group.length > 0 &&
    v.group.length <= 16 &&
    v.group.every(
      (m) =>
        record(m) &&
        pid(m.pid) &&
        pid(m.parent) &&
        typeof m.stamp === "string" &&
        m.stamp.length > 0 &&
        m.stamp.length <= 2048,
    )
  );
}
