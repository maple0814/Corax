import { homedir } from "node:os";
import { lstatSync, readFileSync, opendirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { type Discovery } from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";
// Metadata only: do not follow links, enumerate command arguments or resolve credentials.
export function discover(home = homedir()) {
  const items: Discovery[] = [];
  let partial = false;
  const add = (
    agent: string,
    type: Discovery["type"],
    name: string,
    source: string,
  ) => {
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
    items.push({ agent, type, name, source });
  };
  const safe = (file: string) => {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return;
    if (realpathSync(file) !== file || stat.isSymbolicLink())
      throw Error("scope");
    return stat;
  };
  for (const [agent, root] of [
    ["Codex", ".codex"],
    ["Claude Code", ".claude"],
    ["Shared", ".agents"],
  ]) {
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
      partial = true;
    }
    if (root === ".agents") continue;
    for (const source of root === ".codex"
      ? [".codex/config.toml", ".codex/hooks.json"]
      : [".claude/settings.json", ".claude.json"]) {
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
          const names = new Set<string>();
          for (const m of text.matchAll(
            /^\s*\[\s*mcp_servers\s*\.\s*(?:"([\w.-]+)"|'([\w.-]+)'|([\w-]+))(?:\s*\.\s*[\w-]+)*\s*\]\s*(?:#.*)?$/gm,
          ))
            names.add(m[1] ?? m[2] ?? m[3]);
          for (const name of names) server(name);
          if (/^\s*\[\[?hooks(?:\.|\])/m.test(text))
            add(agent, "hook", "hooks", source);
        } else {
          const data: unknown = JSON.parse(text);
          if (!data || typeof data !== "object" || Array.isArray(data))
            throw Error("format");
          for (const [field, value] of Object.entries(data)) {
            if (!["hooks", "mcpServers"].includes(field)) continue;
            if (!value || typeof value !== "object" || Array.isArray(value)) {
              partial = true;
              continue;
            }
            for (const [key, def] of Object.entries(value)) {
              if (!def || typeof def !== "object") {
                partial = true;
                continue;
              }
              if (field === "hooks") add(agent, "hook", key, source);
              else server(key);
            }
          }
        }
      } catch {
        partial = true;
      }
    }
  }
  return { kind: "discover" as const, items, partial };
}
