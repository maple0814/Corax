import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeProjects } from "../src/runner/workspace.js";
const slot = (n: number) => ({
  key: `dev-${String(n).padStart(32, "0")}`,
  path: `/fixture/${n}`,
});
test("restored project slots reject duplicate identities, main aliases and excess entries", () => {
  const a = slot(1),
    b = slot(2);
  for (const descriptors of [
    [a, a],
    [a, { ...b, path: a.path }],
    [{ ...a, key: "main" }],
    [a, { ...b, key: a.key }],
    [null],
    {},
    Array.from({ length: 8 }, (_, i) => slot(i)),
  ])
    assert.throws(() => mergeProjects([], descriptors));
  assert.throws(() => mergeProjects([], [a], a.path));
  assert.throws(() =>
    mergeProjects([{ ...a, path: "C:\\Work" }], [{ ...b, path: "c:\\work" }]),
  );
});
test("duplicate selections reuse a live slot, but may not silently rebind it", () => {
  const full = Array.from({ length: 7 }, (_, i) => slot(i));
  const first = full[0];
  assert.equal(mergeProjects(full, [{ ...first }])[0], first);
  assert.throws(() => mergeProjects(full, [slot(8)]), /project_limit/);
  assert.throws(
    () => mergeProjects(full, [{ ...first, path: "/other" }]),
    /workspace_invalid/,
  );
});
