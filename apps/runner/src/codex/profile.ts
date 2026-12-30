import { createHash } from "node:crypto";
import { absoluteDirectory } from "./thread-scope.js";
import { join } from "node:path";
import type { AgentProfile } from "@corax/protocol";
import type { CodexAppServerPort } from "./app-server.js";

export function dataDomain(env: NodeJS.ProcessEnv): string {
  const base = process.platform === "win32" ? env.USERPROFILE : env.HOME;
  const path = absoluteDirectory(
    env.CODEX_HOME ?? (base && join(base, ".codex")),
  );
  if (!path) return "codex:unknown";
  return (
    "codex:" +
    createHash("sha256")
      .update(process.platform === "win32" ? path.toLowerCase() : path)
      .digest("hex")
      .slice(0, 32)
  );
}
export function codexProfile(port: CodexAppServerPort): AgentProfile {
  const runtimeVersion = port.identity?.version ?? "unknown";
  const instanceId = port.providerInstanceId ?? "codex:unknown";
  return {
    version: 1,
    runtime: "codex",
    runtimeVersion,
    instanceId,
    capabilities:
      runtimeVersion === "0.177.4"
        ? [
            "readOnly",
            "stream",
            "interrupt",
            "approvals",
            ...(process.platform === "darwin" &&
            /^codex:[a-f0-9]{32}$/.test(instanceId)
              ? (["chatPermissions"] as const)
              : []),
            "usage",
            "compression",
            ...(process.platform === "darwin" &&
            port.nativeCompact &&
            port.startCompact &&
            port.acceptCompact &&
            /^codex:[a-f0-9]{32}$/.test(instanceId)
              ? (["compact"] as const)
              : []),
            "children",
            ...(process.platform === "darwin" &&
            port.generateCandidate &&
            /^codex:[a-f0-9]{32}$/.test(instanceId)
              ? (["reporter", "steer"] as const)
              : []),
            ...(port.nativePlan ? (["plan"] as const) : []),
            ...(port.history ? (["history", "resume"] as const) : []),
          ]
        : [],
  };
}
