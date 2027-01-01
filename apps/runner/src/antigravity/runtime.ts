import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { lstatSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolveExecutable } from "../codex/process-tree.js";
import { safeEnvironment } from "../codex/environment.js";
import type { AgentProfile } from "@corax/protocol";

export function antigravityRuntime(workspace: string) {
  if (process.platform !== "win32") return;
  try {
    const executable = resolveExecutable(
      "agy",
      safeEnvironment("desktop"),
      workspace,
    );
    const file = lstatSync(executable, { bigint: true });
    const version = execFileSync(executable, ["--version"], {
      cwd: tmpdir(),
      env: { SystemRoot: process.env.SystemRoot },
      windowsHide: true,
      encoding: "utf8",
      timeout: 3000,
      maxBuffer: 4096,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (!file.isFile() || version !== "1.6.7") return;
    const hash = createHash("sha256")
      .update(
        [executable, file.dev, file.ino, file.size, file.ctimeNs].join(":"),
      )
      .digest("hex")
      .slice(0, 32);
    const profile: AgentProfile = {
      version: 1,
      instanceId: "antigravity:" + hash,
      runtime: "antigravity",
      runtimeVersion: version,
      capabilities: ["readOnly", "stream", "interrupt"],
    };
    return { executable, profile };
  } catch {
    return;
  }
}
