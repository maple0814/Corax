import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { release } from "node:os";
import { join, resolve } from "node:path";
import { projectRoot } from "../apps/runner/src/config/index.js";

const root = projectRoot();
const run = (command: string, args: string[]) =>
  execFileSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    timeout: 30_000,
  }).trim();

function verifyHeader(bytes: Buffer, windows: boolean, arm: boolean): boolean {
  if (bytes.length < 64) return false;
  if (!windows)
    return (
      bytes.readUInt32LE(0) === 0xfeedfacf &&
      bytes.readUInt32LE(4) === (arm ? 0x100000c : 0x1000007) &&
      bytes.readUInt32LE(12) === 2
    );
  const pe = bytes.readUInt32LE(60);
  return (
    bytes.readUInt16LE(0) === 0x5a4d &&
    pe <= bytes.length - 24 &&
    bytes.readUInt32LE(pe) === 0x4550 &&
    bytes.readUInt16LE(pe + 4) === (arm ? 0xaa64 : 0x8664) &&
    (bytes.readUInt16LE(pe + 22) & 0x2002) === 2
  );
}

function check(): void {
  const windows = process.platform === "win32";
  const arm = process.arch === "arm64";
  if (
    (!windows && process.platform !== "darwin") ||
    (!arm && process.arch !== "x64")
  )
    throw new Error("unsupported_host");
  const platform = windows ? "windows" : "macos";
  if (process.argv.length !== 3 || process.argv[2] !== platform)
    throw new Error("native_platform_required");
  const host = `${arm ? "aarch64" : "x86_64"}-${windows ? "pc-windows-msvc" : "apple-darwin"}`;
  const rust = run("rustc", ["-vV"]);
  if (
    !rust.split(/\r?\n/).includes(`host: ${host}`) ||
    process.env.CARGO_BUILD_TARGET
  )
    throw new Error("native_toolchain_required");
  const cli = process.env.npm_execpath;
  if (!cli) throw new Error("run_via_npm");
  const revision = run("git", ["rev-parse", "HEAD"]);
  const dirty = Boolean(
    run("git", [
      "status",
      "--porcelain",
      "--",
      "apps",
      "packages",
      "scripts",
      "src-tauri",
      "package*.json",
    ]),
  );
  const target = join(root, "src-tauri", "target");
  const output = join(
    target,
    "release",
    windows ? "corax-desktop.exe" : "corax-desktop",
  );
  const result = spawnSync(
    process.execPath,
    [cli, "run", "tauri:build", "--", "--no-bundle"],
    {
      cwd: root,
      env: { ...process.env, CARGO_TARGET_DIR: target, NO_COLOR: "1" },
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  if (result.status !== 0) throw new Error("tauri_build_failed");
  // Require the artifact reported by this successful invocation, even on a cache hit.
  const paths = `${result.stdout}\n${result.stderr}`
    .split(/\r?\n/)
    .map((line) => /Built application at:\s*(.+)$/.exec(line)?.[1]?.trim());
  if (
    !lstatSync(output).isFile() ||
    !paths.some(
      (path) =>
        path &&
        realpathSync.native(resolve(root, path)) ===
          realpathSync.native(output),
    )
  )
    throw new Error("native_artifact_missing");
  const bytes = readFileSync(output);
  if (!verifyHeader(bytes, windows, arm))
    throw new Error("native_architecture_mismatch");
  console.log(
    JSON.stringify({
      check: "native-build",
      status: "pass",
      platform,
      os: release(),
      host,
      node: process.version,
      rust: rust.split(/\r?\n/)[0],
      revision,
      dirty,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    }),
  );
}

try {
  check();
} catch (error) {
  const code =
    error instanceof Error && /^[a-z_]+$/.test(error.message)
      ? error.message
      : "native_check_failed";
  console.error(
    JSON.stringify({ check: "native-build", status: "blocked", code }),
  );
  process.exitCode = 1;
}
