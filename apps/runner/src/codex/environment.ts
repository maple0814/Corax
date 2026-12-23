import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
export function safeEnvironment(
  mode: "dev-isolated" | "desktop" = "dev-isolated",
): NodeJS.ProcessEnv {
  const allowed = [
    "PATH",
    "HOME",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "TMP",
    "TEMP",
    "LANG",
    "LC_ALL",
    "LC_CTYPE",
    "TERM",
    "TERM_PROGRAM",
    "XDG_CONFIG_HOME",
    "XDG_DATA_HOME",
    "XDG_CACHE_HOME",
    "CODEX_HOME",
  ];
  if (process.platform === "win32")
    allowed.push("SystemRoot", "USERPROFILE", "LOCALAPPDATA", "APPDATA");
  const environment: NodeJS.ProcessEnv = {};
  for (const key of allowed) {
    const value = process.env[key];
    if (value !== undefined) environment[key] = value;
  }
  environment.CORAX_MODE = mode;
  if (mode === "desktop" && process.platform === "darwin") {
    const paths = [
      dirname(process.execPath),
      "/opt/homebrew/bin",
      "/usr/local/bin",
    ];
    if (environment.HOME) {
      const nvmd = join(environment.HOME, ".nvmd");
      try {
        const version = readFileSync(join(nvmd, "default"), "utf8").trim();
        if (/^\d+\.\d+\.\d+$/.test(version))
          paths.push(join(nvmd, "versions", version, "bin"));
      } catch {
        /* Optional user-managed CLI. */
      }
      paths.push(join(environment.HOME, ".local/bin"));
    }
    environment.PATH = [...paths, environment.PATH || "/usr/bin:/bin"].join(
      ":",
    );
  }
  return environment;
}
