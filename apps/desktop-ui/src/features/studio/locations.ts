export function relativeSource(file: string, root: string) {
  const normalized = file.replaceAll("\\", "/");
  const base = root.replaceAll("\\", "/").replace(/\/$/, "") + "/";
  const windows = /^[a-z]:\//i.test(base);
  const local = windows
    ? normalized.toLowerCase().startsWith(base.toLowerCase())
    : normalized.startsWith(base);
  const path = local
    ? normalized.slice(base.length)
    : normalized.replace(/^\.\//, "");
  if (
    !path ||
    path.includes(":") ||
    path.split("/").some((part) => !part || part === ".." || part === ".")
  )
    return;
  return path;
}
export function locations(text: string, root: string) {
  const result = new Set<string>();
  for (const match of text
    .replaceAll("\\", "/")
    .matchAll(
      /(?:^|[\s(`"'[])((?:[A-Za-z]:)?\/[^\r\n():`"'<>]*?|[\p{L}\p{N}_./-]+)(?::|#L)(\d+)(:\d+)?/gu,
    )) {
    const file = relativeSource(match[1], root);
    if (file && /\.[a-z0-9]{1,16}$/i.test(file))
      result.add(`${file}:${match[2]}${match[3] ?? ""}`);
    if (result.size === 8) break;
  }
  return [...result];
}
