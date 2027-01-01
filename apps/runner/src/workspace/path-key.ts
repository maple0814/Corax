// Callers resolve the real directory before constructing a durable workspace key.
export function workspacePathKey(resolvedPath: string) {
  return process.platform === "win32"
    ? resolvedPath.toLowerCase()
    : resolvedPath;
}
