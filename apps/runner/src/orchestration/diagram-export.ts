import {
  diagramLayout,
  flowLinks,
  isImplementation,
  sequenceLayout,
  type DiagramView,
  type Implementation,
} from "@corax/protocol";

// Only fixed labels and numeric references are exportable. No arbitrary Mermaid or SVG input.
export function renderDiagram(
  report: Implementation,
  view: DiagramView,
  format: "svg" | "mmd",
) {
  if (!isImplementation(report) || !report.actions.length)
    throw new Error("invalid_report");
  const actions = report.actions;
  const label = (i: number) => {
    const a = actions[i];
    return `${i + 1} ${a.kind} F${a.file + 1} L${a.line}`;
  };
  if (format === "mmd") {
    if (view === "flow")
      return [
        "flowchart TD",
        ...actions.map((a, i) =>
          a.kind === "condition" ? `N${i}{${label(i)}}` : `N${i}[${label(i)}]`,
        ),
        ...flowLinks(actions).map(
          (l) => `N${l.start} -->|${l.label}| N${l.end}`,
        ),
      ].join("\n");
    const { messages, names } = sequenceLayout(actions);
    return [
      "sequenceDiagram",
      ...names.map((_, i) => `participant P${i}`),
      ...messages.map(
        ({ from, to, reply }, i) =>
          `P${from}${reply ? "-->>" : "->>"}P${to}: ${label(i)}`,
      ),
    ].join("\n");
  }
  const { width, height, nodes, links, lanes } = diagramLayout(actions, view);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="monospace" font-size="12" text-anchor="middle">`,
    '<defs><marker id="tip" orient="auto" markerWidth="7" markerHeight="8" refX="7" refY="4"><path d="M0 0 L7 4 0 8Z" fill="#435368"/></marker></defs>',
    '<rect width="100%" height="100%" fill="white"/>',
    ...lanes.map(
      ({ x }, i) =>
        `<text x="${x}" y="24">P${i}</text><path d="M${x} 32V${height}" stroke="#b4c0ce" stroke-dasharray="3 4"/>`,
    ),
    ...links.map(
      (l) =>
        `<path d="${l.path}" marker-end="url(#tip)" fill="none" stroke="#435368" ${l.dashed ? 'stroke-dasharray="5 3"' : ""}/><text x="${l.x}" y="${l.y}">${view === "sequence" ? label(l.start) : l.label}</text>`,
    ),
    ...(view === "flow"
      ? nodes.map(
          ({ x, y }, i) =>
            `<rect x="${x - 104}" y="${y - 17}" width="208" height="34" rx="8" fill="#edf2f8" stroke="#435368"/><text x="${x}" y="${y + 4}">${label(i)}</text>`,
        )
      : []),
    "</svg>",
  ].join("\n");
}
