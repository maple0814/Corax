import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const desktopRoot = resolve(repositoryRoot, "apps/desktop-ui");
const tauriConfig = resolve(repositoryRoot, "src-tauri/tauri.conf.json");
const vitePort = 4173;
const isWindows = process.platform === "win32";

function runSystem(command, args) {
  try {
    return execFileSync(command, args, {
      cwd: repositoryRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 1500,
      maxBuffer: 4 * 1024 * 1024,
    });
  } catch {
    return "";
  }
}

function processSnapshot() {
  if (isWindows) return new Map();
  const output = runSystem("ps", ["-axo", "pid=,ppid=,pgid=,command="]);
  const snapshot = new Map();
  for (const line of output.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!match) continue;
    snapshot.set(Number(match[1]), {
      pid: Number(match[1]),
      parentPid: Number(match[2]),
      groupId: Number(match[3]),
      command: match[4],
    });
  }
  return snapshot;
}

function workingDirectory(pid) {
  if (isWindows) return "";
  const output = runSystem("lsof", [
    "-a",
    "-p",
    String(pid),
    "-d",
    "cwd",
    "-Fn",
  ]);
  const line = output.split("\n").find((entry) => entry.startsWith("n"));
  return line ? line.slice(1) : "";
}

function listenerPids() {
  if (isWindows) return [];
  const output = runSystem("lsof", [
    "-nP",
    `-iTCP:${vitePort}`,
    "-sTCP:LISTEN",
    "-t",
  ]);
  return output
    .split(/\s+/)
    .map(Number)
    .filter((pid) => Number.isInteger(pid) && pid > 1);
}

function ancestorChain(pid, snapshot) {
  const chain = [];
  const visited = new Set();
  let current = snapshot.get(pid);
  while (current && !visited.has(current.pid)) {
    visited.add(current.pid);
    chain.push(current);
    current = snapshot.get(current.parentPid);
  }
  return chain;
}

function isWithinDirectory(path, directory) {
  return path === directory || path.startsWith(`${directory}/`);
}

function staleTauriGroups() {
  const snapshot = processSnapshot();
  if (!snapshot.size) return [];
  const own = snapshot.get(process.pid);
  const groups = new Set();
  for (const pid of listenerPids()) {
    const processInfo = snapshot.get(pid);
    if (!processInfo || !/vite(?:\.js)?/.test(processInfo.command)) continue;
    const cwd = workingDirectory(pid);
    if (!isWithinDirectory(cwd, desktopRoot)) continue;
    const chain = ancestorChain(pid, snapshot);
    const tauri = chain.find(
      (entry) =>
        /(?:^|\/)tauri(?:\.js)?\b/.test(entry.command) &&
        /\bdev\b/.test(entry.command) &&
        entry.command.includes("src-tauri/tauri.conf.json"),
    );
    if (!tauri || !tauri.groupId || tauri.groupId <= 1) continue;
    if (own && tauri.groupId === own.groupId) continue;
    groups.add(tauri.groupId);
  }
  return [...groups];
}

function groupExists(groupId) {
  if (isWindows) return false;
  try {
    process.kill(-groupId, 0);
    return true;
  } catch (error) {
    return error?.code !== "ESRCH";
  }
}

async function terminateGroup(groupId) {
  if (isWindows || groupId <= 1) return;
  try {
    process.kill(-groupId, "SIGTERM");
  } catch {
    return;
  }
  if (await waitForGroupExit(groupId, 2000)) return;
  try {
    process.kill(-groupId, "SIGKILL");
  } catch {
    /* The group exited between the identity check and the signal. */
  }
}

async function cleanStaleDesktopDev() {
  const groups = staleTauriGroups();
  for (const groupId of groups) {
    console.warn(`Cleaning verified Corax Tauri dev process group ${groupId}`);
    await terminateGroup(groupId);
  }
}

function signalGroup(pid, signal) {
  if (!pid) return;
  if (isWindows) {
    try {
      process.kill(pid, signal);
    } catch {
      /* The child already exited. */
    }
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    /* The process group already exited. */
  }
}

function waitForGroupExit(pid, timeoutMs) {
  if (isWindows) return Promise.resolve(true);
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolveResult) => {
    const check = () => {
      if (!groupExists(pid) || Date.now() >= deadline) {
        resolveResult(!groupExists(pid));
        return;
      }
      setTimeout(check, 50);
    };
    check();
  });
}

await cleanStaleDesktopDev();

const command = resolve(
  repositoryRoot,
  "node_modules/.bin",
  isWindows ? "tauri.cmd" : "tauri",
);
const child = spawn(
  command,
  ["dev", "--config", tauriConfig, ...process.argv.slice(2)],
  {
    cwd: repositoryRoot,
    env: process.env,
    shell: false,
    stdio: "inherit",
    detached: !isWindows,
  },
);

let shuttingDown = false;
let forcedShutdown;

function requestShutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  signalGroup(child.pid, signal);
  forcedShutdown = setTimeout(async () => {
    signalGroup(child.pid, "SIGTERM");
    if (!(await waitForGroupExit(child.pid, 2000)))
      signalGroup(child.pid, "SIGKILL");
  }, 1000);
  forcedShutdown.unref();
}

process.on("SIGINT", () => requestShutdown("SIGINT"));
process.on("SIGTERM", () => requestShutdown("SIGTERM"));

child.once("error", (error) => {
  if (forcedShutdown) clearTimeout(forcedShutdown);
  console.error(`Unable to start Tauri dev: ${error.message}`);
  process.exitCode = 1;
});

child.once("exit", (code, signal) => {
  if (forcedShutdown) clearTimeout(forcedShutdown);
  void (async () => {
    if (!isWindows) await terminateGroup(child.pid);
    process.exitCode = typeof code === "number" ? code : signal ? 1 : 1;
  })();
});
