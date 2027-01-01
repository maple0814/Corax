import { antigravityRuntime } from "../antigravity/runtime.js";
import { grokRuntime } from "../grok/runtime.js";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { realpathSync, statSync } from "node:fs";
import { supportsRelayPermissions } from "../codex/turn-permission.js";
import { tmpdir } from "node:os";
import type { AgentProfile, CliAgent, ProviderSettings } from "@corax/protocol";
import { claudeRuntime } from "../claude/runtime.js";
import { geminiRuntime } from "../gemini/runtime.js";
import { safeEnvironment } from "../codex/environment.js";
import { resolveExecutable } from "../codex/process-tree.js";

function executableIdentity(path: string) {
  const file = statSync(path, { bigint: true });
  return [path, file.dev, file.ino, file.size, file.ctimeNs].join(":");
}
function inspectCodex(workspace: string) {
  try {
    const env = safeEnvironment("desktop");
    const path = resolveExecutable("codex", env, workspace);
    const identity = executableIdentity(path);
    const version = execFileSync(path, ["--version"], {
      env,
      cwd: tmpdir(),
      encoding: "utf8",
      windowsHide: true,
      timeout: 3000,
      maxBuffer: 4096,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (version === "codex-cli 0.180.0" || version === "codex-cli 0.177.4")
      return { path, identity, version: version.slice("codex-cli ".length) };
  } catch {
    return;
  }
}
// Runtime availability belongs to this process, never to a database snapshot.
export class CliInventory {
  constructor(private readonly inspect?: (agent: CliAgent) => boolean) {}
  private readonly generation = randomUUID();
  private readonly profiles = new Map<CliAgent, AgentProfile>();
  profile(agent: CliAgent) {
    return this.profiles.get(agent);
  }
  private readonly sources = new Map<string, string>();
  private codex?: ReturnType<typeof inspectCodex>;
  private available(agent: CliAgent, workspace: string) {
    if (this.inspect) return this.inspect(agent);
    if (agent !== "codex") {
      const runtime =
        agent === "claude-code"
          ? claudeRuntime()
          : agent === "antigravity"
            ? antigravityRuntime(workspace)
            : agent === "grok-build"
              ? grokRuntime(workspace)
              : geminiRuntime();
      if (runtime) {
        for (const path of [
          runtime.executable,
          ...("args" in runtime && Array.isArray(runtime.args)
            ? runtime.args
            : []),
        ])
          this.sources.set(path, executableIdentity(path));
        this.profiles.set(agent, runtime.profile);
      }
      return !!runtime;
    }
    this.codex = inspectCodex(workspace);
    if (this.codex && supportsRelayPermissions(this.codex.version))
      this.profiles.set(agent, {
        version: 1,
        instanceId: this.codex.identity,
        runtime: "codex",
        runtimeVersion: this.codex.version,
        capabilities: [
          "readOnly",
          "chatPermissions",
          "approvals",
          "stream",
          "interrupt",
        ],
      });
    return !!this.codex;
  }
  matchesExecutable(path: string, version?: string) {
    if (
      !this.codex ||
      (version !== undefined && version !== this.codex.version)
    )
      return false;
    try {
      return this.codex.identity === executableIdentity(realpathSync(path));
    } catch {
      return false;
    }
  }
  private readonly found = new Map<CliAgent, boolean>();
  view(settings: ProviderSettings, workspace?: string) {
    try {
      if (this.codex && !this.matchesExecutable(this.codex.path)) this.reset();
      for (const [path, id] of this.sources)
        if (executableIdentity(path) !== id) this.reset();
    } catch {
      this.reset();
    }
    for (const p of settings.providers) {
      if (!p.routing) continue;
      const agents = new Set(p.routing.checks.flatMap((c) => c.agents));
      p.routing.available = [...agents].filter((agent) => {
        if (!this.found.has(agent))
          this.found.set(agent, this.available(agent, workspace ?? tmpdir()));
        return this.found.get(agent);
      });
      delete p.routing.codexProfile;
      delete p.routing.claudeProfile;
      delete p.routing.geminiProfile;
      delete p.routing.grokProfile;
      delete p.routing.antigravityProfile;
      if (!workspace) continue;
      for (const agent of p.routing.available) {
        const profile = this.profiles.get(agent);
        if (!profile) continue;
        const hash = createHash("sha256")
          .update(
            JSON.stringify([
              this.generation,
              workspace,
              p.id,
              p.baseUrl,
              p.routing.revision,
              profile.instanceId,
              profile.runtimeVersion,
              profile.runtime === "claude" &&
              profile.runtimeVersion === "2.1.352"
                ? "claude-agent-sdk@0.3.352"
                : profile.runtime,
            ]),
          )
          .digest("hex")
          .slice(0, 32);
        const prefix =
          profile.runtime === "codex" ? "codex-relay" : profile.runtime;
        const bound = { ...profile, instanceId: prefix + ":" + hash };
        if (agent === "codex") p.routing.codexProfile = bound;
        else if (agent === "claude-code") p.routing.claudeProfile = bound;
        else if (agent === "grok-build") p.routing.grokProfile = bound;
        else if (agent === "antigravity") p.routing.antigravityProfile = bound;
        else p.routing.geminiProfile = bound;
      }
    }
    return settings;
  }
  reset() {
    this.codex = undefined;
    this.sources.clear();
    this.profiles.clear();
    this.found.clear();
  }
}
