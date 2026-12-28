import { useMemo, useState } from "react";
import { flowLinks, type Implementation } from "@corax/protocol";
import type { Text } from "../../app/workbench.js";

export function diagramLabel(report: Implementation, i: number, t: Text) {
  const a = report.actions[i];
  return `#${i + 1} · ${t(`diagram_${a.kind}`)} ${a.to === "unknown" ? a.from : a.to}`;
}

export function useDiagramSelection(
  report: Implementation,
  t: Text,
  initial?: { node?: number },
) {
  const [selected, choose] = useState(initial ? initial.node : 0);
  const [query, search] = useState("");
  const rows = useMemo(() => {
    const exits = flowLinks(report.actions);
    return report.actions.map((a, i) => ({
      i,
      text: [
        diagramLabel(report, i, t),
        a.from,
        `${report.files[a.file].path}:${a.line}`,
        ...exits
          .filter((edge) => edge.start === i)
          .map((edge) => `${t(`diagram_${edge.label}`)} → #${edge.end + 1}`),
      ].join(" · "),
    }));
  }, [report, t]);
  const term = query.trim().toLowerCase();
  const matches = rows.filter((m) => m.text.toLowerCase().includes(term));
  const includes = (index: number) => matches.some((m) => m.i === index);
  return {
    query,
    search,
    matches,
    node: selected !== undefined && includes(selected) ? selected : undefined,
    select(index: number) {
      // A direct click in the full diagram can point outside the text results.
      if (!includes(index)) search("");
      choose(index);
    },
  };
}
