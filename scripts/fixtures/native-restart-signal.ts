import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import type { RestartMember } from "./native-restart-contract.js";

// Match the same kernel start stamp and executable image as captureGroup.
export function signalRestartGroup(
  leader: number,
  recorded: RestartMember[],
  kind: "SIGCONT" | "SIGTERM" | "SIGKILL",
) {
  assert(
    process.platform === "darwin" && Number.isSafeInteger(leader) && leader > 1,
  );
  const expected = recorded.find((m) => m.pid === leader);
  assert(expected);
  let rows: string;
  try {
    rows = execFileSync(
      "/bin/ps",
      ["-p", String(leader), "-o", "pid=,pgid=,lstart=,comm="],
      {
        encoding: "utf8",
        timeout: 750,
        maxBuffer: 8192,
        env: { LC_ALL: "C" },
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
  } catch {
    if (restartAbsent(leader) && restartAbsent(leader, true)) return false;
    throw new Error("restart_identity_unverified");
  }
  const match = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(rows);
  if (!match && restartAbsent(leader) && restartAbsent(leader, true))
    return false;
  assert(
    match &&
      Number(match[1]) === leader &&
      Number(match[2]) === leader &&
      match[3] === expected.stamp,
  );
  try {
    return process.kill(-leader, kind);
  } catch (error) {
    if (restartAbsent(leader) && restartAbsent(leader, true)) return false;
    throw error;
  }
}
export function restartAbsent(pid: number, group = false) {
  try {
    process.kill(group ? -pid : pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH";
  }
}
export async function waitRestartExit(pid: number, ms = 6000) {
  const deadline = performance.now() + ms;
  do {
    if (restartAbsent(pid) && restartAbsent(pid, true)) return true;
    await new Promise((resolve) => setTimeout(resolve, 25));
  } while (performance.now() < deadline);
  return false;
}

export async function closedPort(port: number) {
  await assert.rejects(
    fetch(`http://127.0.0.1:${port}/health`, {
      signal: AbortSignal.timeout(1000),
    }),
    (error: unknown) =>
      error instanceof TypeError &&
      (error.cause as NodeJS.ErrnoException)?.code === "ECONNREFUSED",
  );
}
