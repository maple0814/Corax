// The shell returns a canonical path. A Windows dev Runner may remove the
// extended path prefix, and the Windows repository folds case on lookup.
export function project(path: string) {
  if (!/^(?:[a-z]:\\|\\\\)/i.test(path)) return path;
  return path
    .replace(/^\\\\\?\\UNC\\/i, "\\\\")
    .replace(/^\\\\\?\\/, "")
    .toLowerCase();
}

export function sameProject(expected: string, actual?: string) {
  return !!actual && project(expected) === project(actual);
}

export function selectedWorkspace(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 4096 ||
    value.includes("\0")
  )
    throw new Error("workspace_selection_failed");
  return value;
}

export type OpenProject = { key: string; path: string };
export function decodeProject(input: unknown): OpenProject {
  if (
    !input ||
    typeof input !== "object" ||
    !("key" in input) ||
    !("path" in input) ||
    typeof input.key !== "string" ||
    !/^(main|(?:dev|app)-[a-f0-9]{32})$/.test(input.key)
  )
    throw Error("workspace_invalid");
  const path = selectedWorkspace(input.path);
  if (!/^(?:\/|[a-z]:\\|\\\\)/i.test(path)) throw Error("workspace_invalid");
  return { key: input.key, path };
}
