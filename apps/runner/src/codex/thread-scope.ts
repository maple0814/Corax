import { realpathSync, statSync } from "node:fs";
import { isAbsolute, parse } from "node:path";

// Never let the Runner's working directory supply missing native identity.
export function absoluteDirectory(value: unknown): string | undefined {
  if (typeof value !== "string" || !isAbsolute(value)) return;
  if (process.platform === "win32" && parse(value).root.length < 3) return;
  try {
    const directory = realpathSync(value);
    if (statSync(directory).isDirectory()) return directory;
  } catch {
    // An unresolvable or vanished directory cannot establish ownership.
  }
}

export function matchesWorkspace(value: unknown, workspace: string) {
  const directory = absoluteDirectory(value);
  return directory !== undefined && directory === absoluteDirectory(workspace);
}

export const mainSources = ["cli", "vscode", "appServer"] as const;

export function standaloneThread(thread: Record<string, unknown>) {
  // threadSource is a client analytics tag, not a substitute for source.
  return (
    mainSources.some((kind) => kind === thread.source) &&
    thread.parentThreadId == null &&
    thread.agentRole == null &&
    thread.agentNickname == null &&
    (thread.threadSource == null ||
      (typeof thread.threadSource === "string" &&
        thread.threadSource.toLowerCase() !== "subagent")) &&
    (thread.archived === undefined || thread.archived === false)
  );
}
