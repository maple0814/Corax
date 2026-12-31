import { lstatSync, realpathSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  record,
  isNativeModel,
  isLocalProviderInfo,
  classifyModelAgent,
  type LocalProviderInfo,
} from "@corax/protocol";
import { safeEnvironment } from "../codex/environment.js";
import { resolveExecutable } from "../codex/process-tree.js";
import { redactSensitiveText } from "../security/redaction.js";
import { discoverClaudeCode } from "./claude-discovery.js";

// Metadata only. Neither a model alias nor a local binary grants execution.
export function configuredGemini(
  home: string,
  executable: string,
): LocalProviderInfo | undefined {
  const path = join(realpathSync(home), ".gemini", "settings.json");
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (
    !stat?.isFile() ||
    stat.nlink !== 1 ||
    stat.size > 512 * 1024 ||
    realpathSync(path) !== path
  )
    return;
  const settings: unknown = JSON.parse(readFileSync(path, "utf8"));
  const model =
    record(settings) && record(settings.model)
      ? settings.model.name
      : undefined;
  if (
    !isNativeModel(model) ||
    !/^gemini[-.][a-z0-9_.-]+$/i.test(model) ||
    redactSensitiveText(model) !== model
  )
    return;
  return {
    id: "gemini",
    name: "Gemini CLI",
    version: "configured",
    executable,
    models: [model],
    modelAgents: { [model]: classifyModelAgent(model) },
  };
}
export function localCatalogs(
  candidates: LocalProviderInfo[],
  cwd: string,
  home = homedir(),
) {
  const result = candidates.filter(isLocalProviderInfo);
  for (const id of ["claude-code", "gemini"] as const) {
    if (result.some((c) => c.id === id)) continue;
    try {
      const value =
        id === "claude-code"
          ? discoverClaudeCode(home, cwd)
          : configuredGemini(
              home,
              resolveExecutable("gemini", safeEnvironment("desktop"), cwd),
            );
      if (isLocalProviderInfo(value)) result.push(value);
    } catch {
      /* A missing or malformed source cannot mask other catalogs. */
    }
  }
  return result;
}
