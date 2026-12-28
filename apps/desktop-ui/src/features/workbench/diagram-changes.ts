import { flowLinks, type Implementation } from "@corax/protocol";
import type { Text } from "../../app/workbench.js";

type Node = Implementation["actions"][number];
function incompleteAnalysis(report: Implementation) {
  return report.gaps.some(
    (gap) =>
      gap === "source_invalid" ||
      gap === "source_limit" ||
      gap === "source_partial",
  );
}

function same(a: Node, b: Node) {
  return (
    a.kind === b.kind &&
    a.from === b.from &&
    a.to === b.to &&
    a.depth === b.depth
  );
}

// Align at most 180 validated nodes. Inserting a guard should not mark all
// later lines as changed; moving a call across the guard must remain visible.
function compare(
  path: string,
  before: Implementation,
  after: Implementation,
  t: Text,
) {
  const oldFile = before.files.find((file) => file.path === path);
  const newFile = after.files.find((file) => file.path === path);
  if (!oldFile) return [`${path} · ${t("diagramCurrentOnly")}`];
  if (!newFile) return [`${path} · ${t("diagramPreviousOnly")}`];
  if (oldFile.directoryDigest !== newFile.directoryDigest)
    return [`${path} · ${t("diagramDirectoryChanged")}`];
  const rows = (r: Implementation) =>
    r.actions.filter((a) => r.files[a.file].path === path);
  const left = rows(before),
    right = rows(after);
  // v1 records parser gaps for the whole report. An empty file projection
  // may belong to the failed parse, even if a sibling has valid nodes.
  if (
    (!left.length && incompleteAnalysis(before)) ||
    (!right.length && incompleteAnalysis(after))
  )
    return [`${path} · ${t("diagramNodesUnavailable")}`];
  const lengths = Array.from(
    { length: left.length + 1 },
    () => new Uint16Array(right.length + 1),
  );
  for (let i = left.length - 1; i >= 0; i--)
    for (let j = right.length - 1; j >= 0; j--)
      lengths[i][j] = same(left[i], right[j])
        ? 1 + lengths[i + 1][j + 1]
        : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
  const line = (mark: string, a: Node) =>
    [
      mark + " " + path + ":" + a.line,
      t("diagramLevel") + " " + a.depth,
      t(`diagram_${a.kind}`),
      a.to === "unknown" ? a.from : a.from + " → " + a.to,
    ].join(" · ");
  const result: string[] = [];
  const paired = new Map<Node, Node>();
  let i = 0,
    j = 0;
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && same(left[i], right[j])) {
      paired.set(left[i], right[j]);
      i++;
      j++;
    } else if (
      j === right.length ||
      (i < left.length && lengths[i + 1][j] >= lengths[i][j + 1])
    )
      result.push(line("−", left[i++]));
    else result.push(line("+", right[j++]));
  }
  // Compare endpoints through the alignment, not absolute indices. Inserting
  // another file can move every trap without changing a single error path.
  // Identical operands in a different boolean expression can reach different
  // branches. Compare actual outgoing edges, even when every node aligns.
  const branches = (report: Implementation) =>
    flowLinks(report.actions).flatMap(({ start, end, label }) => {
      const source = report.actions[start];
      return report.files[source.file].path === path &&
        (label === "error" ||
          label === "cleanup" ||
          label === "always" ||
          label === "normal" ||
          (source.shortcut && (label === "yes" || label === "no")))
        ? [{ source, target: report.actions[end], label }]
        : [];
    });
  const added = new Set(branches(after));
  const branch = (
    mark: string,
    { source, target, label }: ReturnType<typeof branches>[number],
  ) =>
    `${line(mark, source)} · ${t(`diagram_${label}`)} → ${t(`diagram_${target.kind}`)} ${target.to === "unknown" ? "" : target.to} (${path}:${target.line})`;
  for (const old of branches(before)) {
    const match = [...added].find(
      (next) =>
        next.label === old.label &&
        next.source === paired.get(old.source) &&
        next.target === paired.get(old.target),
    );
    if (match) added.delete(match);
    else result.push(branch("−", old));
  }
  for (const next of added) result.push(branch("+", next));
  return result;
}
export function changes(
  before: Implementation,
  after: Implementation,
  t: Text,
) {
  const paths = new Set([...before.files, ...after.files].map((f) => f.path));
  const result = [...paths].flatMap((path) => compare(path, before, after, t));
  if (!before.actions.length && !after.actions.length)
    result.unshift(t("diagramNoNodes"));
  else if (incompleteAnalysis(before) || incompleteAnalysis(after))
    result.unshift(t("diagramPartialNodes"));
  return result.join("\n");
}
