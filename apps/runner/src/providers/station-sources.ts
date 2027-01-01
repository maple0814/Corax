import { lstatSync, realpathSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  record,
  providerUrl,
  isRemoteModel,
  isStationSource,
  type StationSource,
} from "@corax/protocol";
import { redactSensitiveText } from "../security/redaction.js";

function read(root: string, folder: string, file: string) {
  const path = join(realpathSync(root), folder, file);
  const stat = lstatSync(path);
  if (
    !stat.isFile() ||
    stat.nlink !== 1 ||
    stat.size > 1048576 ||
    realpathSync(path) !== path
  )
    return "";
  return readFileSync(path, "utf8");
}
// Only recognize scalar, non-secret settings inside an explicit provider table.
export function stationSources(root = homedir()) {
  const stations: StationSource[] = [];
  function add(source: StationSource) {
    if (stations.length >= 24 || !isStationSource(source)) return;
    if (Object.values(source).some((v) => redactSensitiveText(v) !== v)) return;
    if (
      stations.some(
        (s) =>
          s.agent === source.agent &&
          s.name === source.name &&
          s.baseUrl === source.baseUrl,
      )
    )
      return;
    stations.push(source);
  }
  try {
    const lines = read(root, ".codex", "config.toml").split(/\r?\n/);
    let section: string | undefined,
      model: string | undefined,
      effort: string | undefined,
      active: string | undefined;
    for (const line of lines) {
      if (/^\s*\[/.test(line)) {
        section =
          /^\s*\[model_providers\.["']?([\w.-]{1,28})["']?\]\s*(?:#.*)?$/.exec(
            line,
          )?.[1] ?? "";
        continue;
      }
      const match =
        /^\s*(model_provider|model|model_reasoning_effort|base_url)\s*=\s*(["'])([^"'\\]+)\2\s*(?:#.*)?$/.exec(
          line,
        );
      if (!match) continue;
      const [, field, , value] = match;
      if (section === undefined) {
        if (field === "model_provider") active = value;
        if (field === "model" && isRemoteModel(value)) model = value;
        if (
          field === "model_reasoning_effort" &&
          ["minimal", "low", "medium", "high", "xhigh"].includes(value)
        )
          effort = value;
      }
      const baseUrl = field === "base_url" && providerUrl(value);
      if (section && baseUrl)
        add({
          agent: "codex",
          name: section,
          baseUrl,
          ...(section === active
            ? { ...(model ? { model } : {}), ...(effort ? { effort } : {}) }
            : {}),
        });
    }
  } catch {
    /* Missing or invalid config only affects this source. */
  }
  for (const agent of ["claude-code", "gemini"] as const) {
    try {
      const claude = agent === "claude-code";
      const config: unknown = JSON.parse(
        read(root, claude ? ".claude" : ".gemini", "settings.json"),
      );
      if (!record(config) || !record(config.env)) continue;
      const base = providerUrl(
        config.env[claude ? "ANTHROPIC_BASE_URL" : "GOOGLE_GEMINI_BASE_URL"],
      );
      if (!base) continue;
      const model = record(config.model)
        ? config.model.name
        : (config.model ?? config.env.ANTHROPIC_MODEL);
      const url = new URL(base);
      const baseUrl =
        url.pathname === "/"
          ? base + (claude ? "/v1" : "/v1beta/openai")
          : base;
      add({
        agent,
        name: claude ? "Claude Code" : "Gemini CLI",
        baseUrl,
        ...(isRemoteModel(model) ? { model } : {}),
      });
    } catch {
      /* Skip one malformed source. */
    }
  }
  return stations;
}
