import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";

export function codexMcpNames(text: string) {
  const names = new Set<string>();
  for (const m of text.matchAll(
    /^\s*\[\s*mcp_servers\s*\.\s*(?:"([\w.-]+)"|'([\w.-]+)'|([\w-]+))(?:\s*\.\s*[\w-]+)*\s*\]\s*(?:#.*)?$/gm,
  ))
    names.add(m[1] ?? m[2] ?? m[3]);
  return names;
}

// A lone enabled=false on a missing entry creates a server without a transport.
export function relayMcpOverrides(
  names: string[] | undefined,
  directory: string,
  workspace: string,
) {
  if (!names?.length) return [];
  const present = new Set<string>();
  for (const root of [directory, join(workspace, ".codex")]) {
    const path = join(root, "config.toml");
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) continue;
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.size > 512 * 1024 ||
      realpathSync(path) !== path
    )
      throw Error("provider_invalid");
    const content = readFileSync(path, "utf8");
    for (const server of codexMcpNames(content)) present.add(server);
  }
  return names.filter((name) => present.has(name));
}
