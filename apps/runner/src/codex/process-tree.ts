import {
  execFileSync,
  type ChildProcessWithoutNullStreams,
} from "node:child_process";
import { accessSync, constants, realpathSync } from "node:fs";
import { delimiter, resolve } from "node:path";

export type AppServerIdentity = Readonly<{
  pid: number;
  processGroupId: number | null;
  startedAt: string;
  executable: string;
  parentPid: number;
  cwd: string;
  version: string;
}>;

export function resolveExecutable(
  executable: string,
  env: NodeJS.ProcessEnv,
  cwd: string,
): string {
  const candidates = executable.includes("/")
    ? [resolve(cwd, executable)]
    : (env.PATH ?? "")
        .split(delimiter)
        .filter(Boolean)
        .map((dir) => resolve(cwd, dir, executable));
  for (const candidate of candidates) {
    try {
      accessSync(candidate, constants.X_OK);
      return realpathSync(candidate);
    } catch {
      /* Try the next entry in the child's PATH. */
    }
  }
  throw new Error("codex_not_found");
}

function groupExists(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export type Member = { pid: number; parent: number; stamp: string };

// No argv or environment: only kernel identity fields for the managed group.
function members(pgid: number): Member[] {
  try {
    const rows = execFileSync(
      "/bin/ps",
      ["-axo", "pid=,ppid=,pgid=,lstart=,comm="],
      {
        encoding: "utf8",
        timeout: 750,
        maxBuffer: 4 * 1024 * 1024,
        env: { LC_ALL: "C" },
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    return rows.split("\n").flatMap((row) => {
      const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(row);
      if (!match || Number(match[3]) !== pgid) return [];
      return [
        { pid: Number(match[1]), parent: Number(match[2]), stamp: match[4] },
      ];
    });
  } catch {
    return [];
  }
}

export function captureGroup(identity: AppServerIdentity): Member[] {
  if (!identity.processGroupId) return [];
  const snapshot = members(identity.processGroupId);
  return snapshot.some(
    (member) =>
      member.pid === identity.pid && member.parent === identity.parentPid,
  )
    ? snapshot
    : [];
}

export async function stopProcessTree(
  child: ChildProcessWithoutNullStreams,
  identity: AppServerIdentity,
  previous: Member[],
): Promise<boolean> {
  const pgid = identity.processGroupId;
  const running = (): boolean =>
    child.exitCode === null && child.signalCode === null;
  const gone = (): boolean =>
    !running() && (pgid === null || !groupExists(pgid));
  if (gone()) return true;
  if (identity.pid !== child.pid || identity.parentPid !== process.pid)
    return false;
  const initial = running() ? captureGroup(identity) : [];
  const owned = initial.length ? initial : previous;
  const wait = async (ms: number): Promise<boolean> => {
    const deadline = Date.now() + ms;
    while (!gone() && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 25));
    return gone();
  };
  const signal = (kind: NodeJS.Signals): boolean => {
    if (pgid === null) return running() && child.kill(kind);
    const current = members(pgid);
    // A still-matching member pins this detached session across leader exit.
    if (
      !current.some((p) =>
        owned.some((old) => old.pid === p.pid && old.stamp === p.stamp),
      )
    )
      return false;
    if (
      current.some(
        (p) => p.pid === pgid && (!running() || p.parent !== process.pid),
      )
    )
      return false;
    try {
      return process.kill(-pgid, kind);
    } catch {
      return false;
    }
  };
  child.stdin.end();
  if (await wait(500)) return true;
  if (!signal("SIGTERM")) return gone();
  if (await wait(1_000)) return true;
  if (!signal("SIGKILL")) return gone();
  await wait(1_500);
  return false; // Forced exit always requires a retained recovery manifest.
}
