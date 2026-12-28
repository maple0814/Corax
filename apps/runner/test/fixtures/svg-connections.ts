import assert from "node:assert/strict";

type Point = { x: number; y: number };

// Read the actual exported orthogonal paths, without importing the layout or
// assuming any lane spacing, node indentation or choice of bypass column.
function points(d: string) {
  const move = /^M(\d+) (\d+)/.exec(d);
  assert(move);
  const result: Point[] = [{ x: Number(move[1]), y: Number(move[2]) }];
  let tail = d.slice(move[0].length);
  while (tail) {
    const segment = /^([HVhv])(-?\d+)/.exec(tail);
    assert(segment);
    const [, op, n] = segment;
    const next = { ...result.at(-1)! };
    const axis = op.toUpperCase() === "H" ? "x" : "y";
    next[axis] = (op === op.toLowerCase() ? next[axis] : 0) + Number(n);
    result.push(next);
    tail = tail.slice(segment[0].length);
  }
  assert(result.length > 1);
  return result;
}

export function svgConnections(body: string, view: "sequence" | "flow") {
  const size = /viewBox="0 0 (\d+) (\d+)"/.exec(body);
  assert(size);
  const lanes = new Map(
    Array.from(
      body.matchAll(/<text x="(\d+)" y="24">(P\d+)<\/text>/g),
      ([, x, name]) => [Number(x), name] as const,
    ),
  );
  const boxes = Array.from(
    body.matchAll(
      /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"[^>]*\/><text [^>]+>(\d+) /g,
    ),
    ([, x, y, w, h, n]) => ({
      left: Number(x),
      top: Number(y),
      right: Number(x) + Number(w),
      bottom: Number(y) + Number(h),
      id: "N" + (Number(n) - 1),
    }),
  );
  const node = ({ x, y }: Point) => {
    const hit = boxes.filter(
      (b) =>
        (x === b.right && y === (b.top + b.bottom) / 2) ||
        (x === (b.left + b.right) / 2 && (y === b.top || y === b.bottom)),
    );
    assert.equal(hit.length, 1, "unattached_endpoint");
    return hit[0].id;
  };
  return Array.from(
    body.matchAll(/<path d="([^"]+)"([^>]*)\/><text [^>]+>([^<]+)<\/text>/g),
    ([, d, attrs, label]) => {
      assert(attrs.includes('marker-end="url(#tip)"'), "missing_arrow");
      const dashed = attrs.includes('stroke-dasharray="5 3"');
      const route = points(d);
      for (const [i, p] of route.entries()) {
        assert(
          p.x >= 0 &&
            p.x < Number(size[1]) &&
            p.y >= 0 &&
            p.y < Number(size[2]),
        );
        if (!i) continue;
        const q = route[i - 1];
        for (const b of boxes)
          assert(
            Math.max(p.x, q.x) <= b.left ||
              Math.min(p.x, q.x) >= b.right ||
              Math.max(p.y, q.y) <= b.top ||
              Math.min(p.y, q.y) >= b.bottom,
            "arrow_crosses_node",
          );
      }
      const start = route[0],
        end = route.at(-1)!;
      if (view === "sequence") {
        assert(lanes.has(start.x) && lanes.has(end.x));
        assert(start.x === end.x ? end.y > start.y : end.y === start.y);
        return `${lanes.get(start.x)}${dashed ? "-->>" : "->>"}${lanes.get(end.x)}`;
      }
      assert.equal(dashed, label === "error", "wrong_error_style");
      return `${node(start)} -->|${label}| ${node(end)}`;
    },
  );
}
