import { homedir } from "node:os";
import { codexMcpNames } from "../codex/mcp-config.js";
import { lstatSync, readFileSync, opendirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import {
  discoveryTypes,
  discoveryKey,
  type Discovery,
  type DiscoveryType,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
// Metadata only: do not follow links, enumerate command arguments or resolve credentials.
export function discover(
  home = homedir(),
  types: readonly DiscoveryType[] = discoveryTypes,
  workspace?: string,
) {
  const device = scan(home, types, false);
  if (!workspace || workspace === home) return device;
  const project = scan(workspace, types, true);
  const items = [...project.items, ...device.items];
  const issues = [...(project.issues ?? []), ...(device.issues ?? [])].slice(
    0,
    32,
  );
  return {
    kind: "discover" as const,
    items: items.slice(0, 256),
    partial: project.partial || device.partial || items.length > 256,
    ...(issues.length ? { issues } : {}),
  };
}
function scan(home: string, types: readonly DiscoveryType[], project: boolean) {
  const issues = new Set<string>();
  const seen = new Set<string>();
  const problem = (source: string) => {
    partial = true;
    if (issues.size < 32) issues.add((project ? "./" : "~/") + source);
  };
  const servers = types.includes("mcp") || types.includes("computer");
  const hooks = types.includes("hook");
  const items: Discovery[] = [];
  let partial = false;
  const add = (
    agent: string,
    type: Discovery["type"],
    name: string,
    source: string,
  ) => {
    if (!types.includes(type)) return;
    if (
      items.length >= 256 ||
      !name ||
      name.length > 200 ||
      /[\p{Cc}]/u.test(name) ||
      redactSensitiveText(name) !== name
    ) {
      partial = true;
      return;
    }
    const key = discoveryKey({
      agent,
      type,
      name,
      source: project ? home + "\0" + source : source,
    });
    if (seen.has(key)) return;
    seen.add(key);
    items.push({
      agent,
      type,
      name,
      source,
      key,
      scope: project ? "workspace" : agent === "Shared" ? "shared" : "device",
      owner: agent,
    });
  };
  const safe = (file: string) => {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return;
    if (realpathSync(file) !== file || stat.isSymbolicLink())
      throw Error("scope");
    return stat;
  };
  const readJsonMcp = (agent: string, source: string) => {
    try {
      const file = join(home, source);
      const stat = safe(file);
      if (!stat) return;
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 512 * 1024)
        throw Error("size");
      const data: unknown = JSON.parse(readFileSync(file, "utf8"));
      if (!data || typeof data !== "object" || Array.isArray(data))
        throw Error("format");
      const serversValue = (data as Record<string, unknown>).mcpServers;
      if (serversValue === undefined) return;
      if (
        !serversValue ||
        typeof serversValue !== "object" ||
        Array.isArray(serversValue)
      )
        throw Error("format");
      for (const [name, definition] of Object.entries(serversValue)) {
        if (
          !definition ||
          typeof definition !== "object" ||
          Array.isArray(definition)
        ) {
          problem(source);
          continue;
        }
        add(
          agent,
          /computer[-_ ]?use/i.test(name) ? "computer" : "mcp",
          name,
          source,
        );
      }
    } catch {
      problem(source);
    }
  };
  if (project && servers) readJsonMcp("Claude Code", ".mcp.json");
  for (const [agent, root] of [
    ["Codex", ".codex"],
    ["Claude Code", ".claude"],
    ["Shared", ".agents"],
  ]) {
    if (types.includes("skill"))
      try {
        const dir = join(home, root, "skills");
        if (safe(dir)?.isDirectory()) {
          const d = opendirSync(dir);
          try {
            let i = 0;
            for (let e = d.readSync(); e; e = d.readSync()) {
              if (++i > 256) {
                partial = true;
                break;
              }
              if (
                e.isDirectory() &&
                !e.name.startsWith(".") &&
                safe(join(dir, e.name, "SKILL.md"))?.isFile()
              )
                add(agent, "skill", e.name, root + "/skills");
            }
          } finally {
            d.closeSync();
          }
        }
      } catch {
        problem(root + "/skills");
      }
    if (root === ".agents" || (!servers && !hooks)) continue;
    for (const source of root === ".codex"
      ? [".codex/config.toml", ".codex/hooks.json"]
      : [
          ".claude/settings.json",
          ".claude.json",
          ...(project ? [".claude/settings.local.json"] : []),
        ]) {
      if (!hooks && source.endsWith("hooks.json")) continue;
      try {
        const file = join(home, source),
          s = safe(file);
        if (!s) continue;
        if (!s.isFile() || s.nlink !== 1 || s.size > 512 * 1024)
          throw Error("size");
        const text = readFileSync(file, "utf8");
        const server = (name: string) =>
          add(
            agent,
            /computer[-_ ]?use/i.test(name) ? "computer" : "mcp",
            name,
            source,
          );
        if (source.endsWith(".toml")) {
          if (servers) for (const name of codexMcpNames(text)) server(name);
          if (hooks && /^\s*\[\[?hooks(?:\.|\])/m.test(text))
            add(agent, "hook", "hooks", source);
        } else {
          const data: unknown = JSON.parse(text);
          if (!data || typeof data !== "object" || Array.isArray(data))
            throw Error("format");
          for (const [field, value] of Object.entries(data)) {
            if (
              !(hooks && field === "hooks") &&
              !(servers && field === "mcpServers")
            )
              continue;
            if (!value || typeof value !== "object" || Array.isArray(value)) {
              problem(source);
              continue;
            }
            for (const [key, def] of Object.entries(value)) {
              if (
                !def ||
                typeof def !== "object" ||
                (field === "mcpServers" && Array.isArray(def))
              ) {
                problem(source);
                continue;
              }
              if (field === "hooks") add(agent, "hook", key, source);
              else server(key);
            }
          }
        }
      } catch {
        problem(source);
      }
    }
  }
  for (const [agent, source] of [
    ["Gemini CLI", ".gemini/settings.json"],
    ["Antigravity", ".gemini/antigravity/mcp_config.json"],
    ["Cursor", ".cursor/mcp.json"],
  ]) {
    if (servers) readJsonMcp(agent, source);
  }
  if (types.includes("skill")) {
    for (const [agent, root] of [
      ["Gemini CLI", ".gemini/skills"],
      ["Antigravity", ".gemini/antigravity/skills"],
      ["Antigravity", ".gemini/antigravity-cli/skills"],
      ["Cursor", ".cursor/skills"],
      ["Cursor", ".cursor/skills-cursor"],
    ]) {
      try {
        const dir = join(home, root);
        if (!safe(dir)?.isDirectory()) continue;
        const entries = opendirSync(dir);
        try {
          let count = 0;
          for (
            let entry = entries.readSync();
            entry;
            entry = entries.readSync()
          ) {
            if (++count > 256) {
              partial = true;
              break;
            }
            if (
              entry.isDirectory() &&
              !entry.name.startsWith(".") &&
              safe(join(dir, entry.name, "SKILL.md"))?.isFile()
            )
              add(agent, "skill", entry.name, root);
          }
        } finally {
          entries.closeSync();
        }
      } catch {
        problem(root);
      }
    }
  }
  return {
    kind: "discover" as const,
    items,
    partial,
    ...(issues.size ? { issues: [...issues] } : {}),
  };
}
