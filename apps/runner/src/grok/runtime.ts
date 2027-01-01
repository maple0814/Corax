import { execFileSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { lstatSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolveExecutable } from "../codex/process-tree.js";
import { safeEnvironment } from "../codex/environment.js";
import type { AgentProfile } from "@corax/protocol";
export const grokVersion = "1.0.112";
export function grokExecutable(workspace: string) {
  const local = join(homedir(), ".grok", "bin", "grok-" + grokVersion + ".exe");
  const installed =
    process.platform === "win32" &&
    lstatSync(local, { throwIfNoEntry: false })?.isFile();
  if (installed && realpathSync(local) !== local)
    throw Error("binding_changed");
  return resolveExecutable(
    installed ? local : "grok",
    safeEnvironment("desktop"),
    workspace,
  );
}
export function grokRuntime(workspace: string) {
  if (process.platform !== "win32") return;
  try {
    const executable = grokExecutable(workspace);
    const file = lstatSync(executable, { bigint: true });
    if (!file.isFile()) return;
    const version = execFileSync(executable, ["--version"], {
      cwd: tmpdir(),
      env: { SystemRoot: process.env.SystemRoot },
      encoding: "utf8",
      timeout: 3000,
      maxBuffer: 4096,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (version !== "grok 1.0.112 (87734434fd21)") return;
    const instanceId =
      "grok-build:" +
      createHash("sha256")
        .update(
          [executable, file.dev, file.ino, file.size, file.ctimeNs].join(":"),
        )
        .digest("hex")
        .slice(0, 32);
    const profile: AgentProfile = {
      version: 1,
      instanceId,
      runtime: "grok-build",
      runtimeVersion: grokVersion,
      capabilities: [
        "chatPermissions",
        "approvals",
        "stream",
        "interrupt",
        "workspaceWrite",
      ],
    };
    return { executable, profile };
  } catch {
    return;
  }
}
