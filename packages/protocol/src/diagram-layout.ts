import type { Behavior } from "./implementation.js";
export type DiagramView = "sequence" | "flow";
export type Link = {
  start: number;
  end: number;
  label: "next" | "yes" | "no" | "error" | "cleanup" | "always" | "normal";
};
// Follow lexical branches inside a single function; never infer a call target across files.
function traceFlow(actions: Behavior[]) {
  const links: Link[] = [];
  const reachable = new Set<number>();
  let normal = false;
  for (const [i, a] of actions.entries()) {
    const entry =
      !i ||
      a.kind === "entry" ||
      actions[i - 1].file !== a.file ||
      (a.from === "module" && a.depth === 0 && actions[i - 1].from !== a.from);
    if (entry) reachable.add(i);
    const link = (end: number, label: Link["label"]) => {
      if (end <= i) return;
      links.push({ start: i, end, label });
      if (reachable.has(i)) reachable.add(end);
    };
    if (a.kind === "finally") {
      normal =
        entry ||
        links.some(
          ({ start, end, label }) =>
            end === i &&
            reachable.has(start) &&
            label !== "cleanup" &&
            label !== "error",
        );
    }
    if (a.kind === "throw" || a.kind === "return") {
      if (a.trap !== undefined)
        link(a.trap, a.kind === "return" ? "cleanup" : "error");
      continue;
    }
    const owner = a.kind === "entry" ? a.to : a.from;
    const local = (j: number) =>
      actions[j]?.file === a.file &&
      actions[j].kind !== "entry" &&
      actions[j].from === owner;
    const after = (j: number, depth: number) => {
      while (local(j) && actions[j].depth > depth) j++;
      return j;
    };
    const skip = (j: number) => {
      while (local(j) && ["otherwise", "catch"].includes(actions[j].kind))
        j = after(j + 1, actions[j].depth);
      return local(j) ? j : -1;
    };
    const outcome = (test: number, label: "yes" | "no") => {
      if (label === "yes") return skip(test + 1);
      const alternate = after(test + 1, a.depth);
      return local(alternate) &&
        actions[alternate].depth === a.depth &&
        actions[alternate].kind === "otherwise"
        ? alternate
        : skip(alternate);
    };
    if (a.kind === "condition") {
      for (const label of ["yes", "no"] as const) {
        const jump = a.shortcut;
        if (!jump) link(outcome(i, label), label);
        else if (jump.when !== label) link(i + 1, label);
        else {
          const target = i + jump.offset;
          link(
            jump.mode === "evaluate" ? target : outcome(target, label),
            label,
          );
        }
      }
    } else {
      const next = skip(i + 1);
      if (a.kind === "resume") {
        if (normal && reachable.has(i)) link(next, "normal");
      } else if (a.trap === next && actions[next]?.kind === "finally") {
        link(next, "always");
      } else {
        if (a.trap !== undefined) link(a.trap, "error");
        link(next, "next");
      }
    }
  }
  return { links, reachable };
}
export function flowLinks(actions: Behavior[]) {
  return traceFlow(actions).links;
}

// The cleanup body is its own single-entry region. Probe its lexical end so
// branches that all override the pending result don't invent a later reply.
export function cleanupFallsThrough(region: Behavior[]) {
  const end: Behavior = { ...region[0], kind: "resume" };
  return traceFlow([...region, end]).reachable.has(region.length);
}
export function sequenceLayout(actions: Behavior[]) {
  const continuing = new Set(
    (actions.some((a) => a.kind === "resume") ? flowLinks(actions) : [])
      .filter((l) => l.label === "normal")
      .map((l) => l.start),
  );
  const names: string[] = [];
  const files: (number | undefined)[] = [];
  const participants = new Map<string, number>();
  // The synthetic caller is not a source symbol. The parser never resolves
  // imports, so two files cannot establish a shared target by spelling alone.
  const participant = (name: string, file?: number) => {
    const key = `${file ?? "external"}:${name}`;
    const existing = participants.get(key);
    if (existing !== undefined) return existing;
    const index = names.length;
    names.push(name);
    files.push(file);
    participants.set(key, index);
    return index;
  };
  const messages = actions.map((a, i) => {
    const from =
      a.kind === "entry" ? participant("caller") : participant(a.from, a.file);
    const reply =
      a.kind === "return" ||
      a.kind === "throw" ||
      (a.kind === "resume" && !continuing.has(i));
    const to = reply
      ? a.trap === undefined
        ? participant("caller")
        : from
      : ["call", "await", "entry"].includes(a.kind)
        ? participant(a.to, a.file)
        : from;
    return { from, to, reply };
  });
  return { names, files, messages };
}
// Numeric geometry is shared by the accessible desktop view and the redacted SVG export.
export function diagramLayout(actions: Behavior[], view: DiagramView) {
  const seq = view === "sequence";
  const { names, files, messages } = sequenceLayout(actions);
  const lane = (i: number) => 110 + i * 180;
  const row = (i: number) => 76 + 64 * i;
  const nodes = actions.map((a, i) => ({
    x: seq ? lane(messages[i].from) : 132 + Math.min(a.depth, 8) * 28,
    y: row(i),
  }));
  // Long edges must clear even the deepest indented box. Keep a column
  // until the edge has ended instead of reusing it every eight levels.
  const outside = Math.max(412, ...nodes.map((node) => node.x + 128));
  const columnEnds: number[] = [];
  // Empty branches can both reach the very next node. Only one arrow
  // can use its top port; route the other around the side like a long edge.
  const topPorts = new Set<number>();
  const bypass = (start: number, end: number) => {
    const free = columnEnds.findIndex((last) => last < start);
    const column = free === -1 ? columnEnds.length : free;
    columnEnds[column] = end;
    return outside + column * 48;
  };
  const links = seq
    ? messages.map(({ from, to, reply }, i) => {
        const x = lane(from),
          z = lane(to),
          y = row(i);
        const path = x === z ? `M${x} ${y}h48v16h-48` : `M${x} ${y}H${z}`;
        return {
          path,
          start: i,
          end: i,
          label: "next" as const,
          dashed: reply,
          x: (x + z) / 2,
          y: y - 8,
        };
      })
    : flowLinks(actions).map(({ start, end, label }) => {
        const a = nodes[start],
          b = nodes[end],
          adjacent = end === start + 1 && !topPorts.has(end),
          via = adjacent ? 0 : bypass(start, end);
        if (adjacent) topPorts.add(end);
        const path = adjacent
          ? `M${a.x} ${a.y + 17}V${b.y - 31}H${b.x}V${b.y - 17}`
          : `M${a.x + 104} ${a.y}H${via}V${b.y}H${b.x + 104}`;
        return {
          path,
          start,
          end,
          label,
          dashed: label === "error",
          x: adjacent ? b.x + 26 : via + 24,
          y: adjacent ? b.y - 20 : a.y + 15,
        };
      });
  return {
    nodes,
    links,
    lanes: seq
      ? names.map((name, i) => ({
          name,
          x: lane(i),
          file: files[i],
          disambiguate: names.some(
            (other, j) => j !== i && other === name && files[j] !== undefined,
          ),
        }))
      : [],
    width: seq
      ? Math.max(420, lane(names.length))
      : Math.max(555, outside + columnEnds.length * 48 + 12),
    height: row(actions.length) + 16,
  };
}
