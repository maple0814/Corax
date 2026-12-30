import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  classifyModelAgent,
  isNativeModel,
  providerUrl,
  type LocalProviderInfo,
} from "@corax/protocol";
import { resolveExecutable } from "../codex/process-tree.js";
import { safeEnvironment } from "../codex/environment.js";
import { catalog } from "./compatible.js";

type ApiSource = {
  baseUrl: string;
  key: string;
  headers?: Record<string, string>;
};

const MAX_CONFIG_BYTES = 1024 * 1024;

function jsonString(value: string): string | undefined {
  try {
    const escaped = value.replaceAll("\\", "\\\\").replaceAll('"', '\\"');
    const parsed: unknown = JSON.parse(`"${escaped}"`);
    return typeof parsed === "string" ? parsed : undefined;
  } catch {
    return;
  }
}

function tomlSources(home: string): ApiSource[] {
  const path = join(home, ".codex", "config.toml");
  const content = readFileSync(path, "utf8");
  if (Buffer.byteLength(content, "utf8") > MAX_CONFIG_BYTES)
    throw new Error("codex_config_too_large");
  const sources: ApiSource[] = [];
  let baseUrl: string | undefined;
  let key: string | undefined;
  const flush = () => {
    const base = baseUrl && providerUrl(baseUrl);
    if (base && key) sources.push({ baseUrl: base, key });
    baseUrl = undefined;
    key = undefined;
  };
  for (const line of content.split(/\r?\n/u)) {
    if (/^\s*\[model_providers\.[^\]]+\]\s*$/u.test(line)) {
      flush();
      continue;
    }
    const match =
      /^\s*(base_url|experimental_bearer_token)\s*=\s*"([^"]*)"/u.exec(line);
    if (!match) continue;
    const value = jsonString(match[2]);
    if (match[1] === "base_url") baseUrl = value;
    else key = value;
  }
  flush();
  return sources;
}

function claudeSource(home: string): ApiSource | undefined {
  const path = join(home, ".claude", "settings.json");
  const content = readFileSync(path, "utf8");
  if (Buffer.byteLength(content, "utf8") > MAX_CONFIG_BYTES)
    throw new Error("claude_settings_too_large");
  const settings: unknown = JSON.parse(content);
  if (!settings || typeof settings !== "object" || Array.isArray(settings))
    throw new Error("claude_settings_invalid");
  const env = (settings as Record<string, unknown>).env;
  if (!env || typeof env !== "object" || Array.isArray(env)) return;
  const values = env as Record<string, unknown>;
  const base =
    typeof values.ANTHROPIC_BASE_URL === "string"
      ? providerUrl(values.ANTHROPIC_BASE_URL)
      : undefined;
  const key =
    typeof values.ANTHROPIC_AUTH_TOKEN === "string"
      ? values.ANTHROPIC_AUTH_TOKEN
      : undefined;
  if (!base || !key) return;
  return {
    baseUrl: base,
    key,
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
  };
}

async function readModels(
  source: ApiSource,
  request: typeof fetch,
): Promise<string[]> {
  return catalog(
    source.baseUrl,
    source.key,
    AbortSignal.timeout(15_000),
    request,
    isNativeModel,
    source.headers,
  );
}

function candidate(
  id: "codex" | "claude-code",
  name: string,
  executable: string,
  models: string[],
): LocalProviderInfo {
  const list = [...new Set(models)].sort();
  return {
    id,
    name,
    executable,
    version: "configured-api",
    models: list,
    modelAgents: Object.fromEntries(
      list.map((model) => [model, classifyModelAgent(model)]),
    ),
  };
}

export async function discoverLocalApiModels(
  home = homedir(),
  cwd = process.cwd(),
  request: typeof fetch = fetch,
): Promise<LocalProviderInfo[]> {
  const result: LocalProviderInfo[] = [];
  try {
    const sources = tomlSources(home);
    const models: string[] = [];
    const seen = new Set<string>();
    for (const source of sources) {
      const sourceKey = `${source.baseUrl}\u0000${source.key}`;
      if (seen.has(sourceKey)) continue;
      seen.add(sourceKey);
      try {
        models.push(...(await readModels(source, request)));
      } catch {
        /* Try the next configured Codex source. */
      }
    }
    if (models.length) {
      let executable = "codex";
      try {
        executable = resolveExecutable("codex", safeEnvironment(), cwd);
      } catch {
        /* Keep a stable executable label when PATH resolution is unavailable. */
      }
      result.push(candidate("codex", "Codex", executable, models));
    }
  } catch {
    /* Missing or malformed Codex config is handled by the app-server fallback. */
  }
  try {
    const source = claudeSource(home);
    if (source) {
      const models = await readModels(source, request);
      if (models.length) {
        let executable = "claude";
        try {
          executable = resolveExecutable("claude", safeEnvironment(), cwd);
        } catch {
          /* The API directory is still usable for discovery. */
        }
        result.push(
          candidate("claude-code", "Claude Code", executable, models),
        );
      }
    }
  } catch {
    /* Fall back to the public settings model list in the caller. */
  }
  return result;
}
