import type { FileChange } from "@corax/protocol";
export type DiffLine = {
  index: number;
  text: string;
  old?: number;
  next?: number;
  kind: "hunk" | "added" | "removed" | "context" | "meta";
};
export function parsePatch(patch: string): DiffLine[] {
  let old = 0,
    next = 0,
    body = false;
  return patch
    .replace(/\n$/, "")
    .split("\n")
    .map((text, index) => {
      const header = text.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/);
      if (header) {
        old = Number(header[1]);
        next = Number(header[2]);
        body = true;
        return { text, index, kind: "hunk" };
      }
      if (body && text.startsWith("+"))
        return { text, index, kind: "added", next: next++ };
      if (body && text.startsWith("-"))
        return { text, index, kind: "removed", old: old++ };
      if (body && text.startsWith(" "))
        return { text, index, kind: "context", old: old++, next: next++ };
      return { text, index, kind: "meta" };
    });
}
export function pairLines(lines: DiffLine[]) {
  const rows: { left?: DiffLine; right?: DiffLine }[] = [];
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    if (
      line.kind === "context" ||
      line.kind === "hunk" ||
      line.kind === "meta"
    ) {
      rows.push({ left: line, right: line });
      i++;
      continue;
    }
    const left: DiffLine[] = [],
      right: DiffLine[] = [];
    while (lines[i]?.kind === "removed") left.push(lines[i++]);
    while (lines[i]?.kind === "added") right.push(lines[i++]);
    for (let j = 0; j < Math.max(left.length, right.length); j++)
      rows.push({ left: left[j], right: right[j] });
  }
  return rows;
}
export function describeFiles(files: FileChange[], verb: string) {
  let added = 0,
    removed = 0;
  const names = new Set<string>();
  for (const f of files) {
    added += f.added;
    removed += f.removed;
    for (const m of f.patch.matchAll(
      /^\+\s*(?:export\s+)?(?:async\s+)?(?:class|function|const|type|interface|def|fn|struct|func)\s+([\w$]+)/gm,
    ))
      if (names.size < 3) names.add(m[1]);
  }
  const subject = names.size
    ? [...names].join(", ")
    : files.map((f) => f.path).join(", ");
  return `${verb} ${subject.slice(0, 180)} (+${added} −${removed})`;
}
