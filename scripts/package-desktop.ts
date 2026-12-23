import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
const windows = process.platform === "win32";
if (!windows && process.platform !== "darwin")
  throw new Error("unsupported_host");
const flags = process.argv.slice(2);
if (flags.some((flag) => flag !== "--no-bundle"))
  throw new Error("unsupported_flag");
const noBundle = flags.includes("--no-bundle");
execFileSync(
  process.execPath,
  [
    "node_modules/@tauri-apps/cli/tauri.js",
    "build",
    "--config",
    "src-tauri/tauri.release.conf.json",
    ...(windows || noBundle ? ["--no-bundle"] : []),
  ],
  { stdio: "inherit" },
);
const release = "src-tauri/target/release";
if (!noBundle && windows) {
  const dest = mkdtempSync(join(release, "Corax-portable-"));
  mkdirSync(join(dest, "runtime"));
  copyFileSync(join(release, "corax-desktop.exe"), join(dest, "Corax.exe"));
  for (const name of [
    "runner.mjs",
    "runtime.json",
    "node.exe",
    "NODE-LICENSE.txt",
    "WS-LICENSE.txt",
  ])
    copyFileSync(
      join("src-tauri/target/runtime", name),
      join(dest, "runtime", name),
    );
  console.log(dest);
} else if (!noBundle) {
  const app = join(release, "bundle/macos/Corax.app");
  if (!process.env.APPLE_SIGNING_IDENTITY)
    execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", app], {
      stdio: "inherit",
    });
  execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", app], {
    stdio: "inherit",
  });
}
