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

// One slot per directory, and one directory per slot. Keep existing object
// identity on a repeat selection so that its connected controller survives.
export function mergeProjects(
  current: readonly OpenProject[],
  descriptors: unknown,
  primary?: string,
) {
  if (!Array.isArray(descriptors) || descriptors.length > 7)
    throw Error("workspace_invalid");
  const result = [...current];
  const seen = new Set<string>();
  for (const descriptor of descriptors) {
    const slot = decodeProject(descriptor);
    if (
      slot.key === "main" ||
      seen.has(slot.key) ||
      (primary && sameProject(primary, slot.path))
    )
      throw Error("workspace_invalid");
    seen.add(slot.key);
    const prior = result.find(
      (p) => p.key === slot.key || sameProject(p.path, slot.path),
    );
    if (prior) {
      if (prior.key !== slot.key || !sameProject(prior.path, slot.path))
        throw Error("workspace_invalid");
      continue;
    }
    if (result.length === 7) throw Error("project_limit");
    result.push(slot);
  }
  return result;
}
