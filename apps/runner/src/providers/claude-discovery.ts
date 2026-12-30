import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  isNativeModel,
  classifyModelAgent,
  type LocalProviderInfo,
} from "@corax/protocol";
import { resolveExecutable } from "../codex/process-tree.js";
import { safeEnvironment } from "../codex/environment.js";

const MAX_SETTINGS_BYTES = 1024 * 1024;
const MAX_MODELS = 100;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function model(value: unknown): value is string {
  return isNativeModel(value) && value.length <= 128;
}

/**
 * Reads only Claude Code's public model selection fields. Authentication,
 * hooks, history, sessions and key files never cross this boundary.
 */
export function discoverClaudeCode(
  home = homedir(),
  cwd = process.cwd(),
): LocalProviderInfo {
  const path = join(home, ".claude", "settings.json");
  const content = readFileSync(path);
  if (content.byteLength > MAX_SETTINGS_BYTES)
    throw new Error("claude_settings_too_large");
  const settings: unknown = JSON.parse(content.toString("utf8"));
  if (!record(settings)) throw new Error("claude_settings_invalid");
  const models = new Set<string>();
  if (model(settings.model)) models.add(settings.model);
  const picker = settings.modelPicker;
  if (record(picker) && Array.isArray(picker.options))
    for (const option of picker.options.slice(0, MAX_MODELS))
      if (record(option) && model(option.model)) models.add(option.model);
  const modelSettings = settings.modelSettings;
  if (record(modelSettings))
    for (const modelId of Object.keys(modelSettings).slice(0, MAX_MODELS))
      if (model(modelId)) models.add(modelId);
  const env = settings.env;
  if (record(env))
    for (const key of [
      "ANTHROPIC_DEFAULT_HAIKU_MODEL",
      "ANTHROPIC_DEFAULT_SONNET_MODEL",
      "ANTHROPIC_DEFAULT_OPUS_MODEL",
      "ANTHROPIC_SMALL_FAST_MODEL",
    ])
      if (model(env[key])) models.add(env[key]);
  if (!models.size) throw new Error("claude_models_empty");
  let executable = "claude";
  try {
    executable = resolveExecutable("claude", safeEnvironment(), cwd);
  } catch {
    /* The settings file is still useful for a later explicit runtime check. */
  }
  const list = [...models].sort();
  return {
    id: "claude-code",
    name: "Claude Code",
    executable,
    version: "configured",
    models: list,
    modelAgents: Object.fromEntries(
      list.map((modelId) => [modelId, classifyModelAgent(modelId)]),
    ),
  };
}
