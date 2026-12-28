import assert from "node:assert/strict";
import test from "node:test";
import { attemptDetails } from "./attempt-detail-fixture.js";
import { retryFixture } from "./workflow-retry-fixture.js";

test("stop and retry requests are not agent output, including after a late binding and a new attempt", () => {
  for (const [kind, n] of [
    ["retry", 2],
    ["retry", 3],
    ["retry", 4],
    ["cancel", 3],
    ["cancel", 4],
  ] as const) {
    const item = attemptDetails(kind, n).instances!.find(
      (x) => x.key === "run:a:1",
    )!;
    assert.equal(item.output, undefined, `${kind} ${n}`);
  }
  const first = retryFixture().instances!.find((x) => x.thread === "first")!;
  assert.equal(first.output, undefined);
});

test("only a successful summary is output, even if a failure has exactly the same text", () => {
  const first = (kind: "legacy" | "conflict") =>
    attemptDetails(kind).instances!.find((x) => x.key === "run:a:1")!;
  assert.equal(first("legacy").output, "target_exists");
  assert.equal(first("conflict").output, undefined);
  const rows = retryFixture(9, true).instances!;
  assert.equal(
    rows.find((x) => x.thread === "sibling")?.output,
    "executor_unknown",
  );
  assert.equal(rows.find((x) => x.thread === "first")?.output, undefined);
});

test("a retry retains two dispatch references and the correct versions after failure", () => {
  const rows = attemptDetails("retry").instances!;
  for (const [thread, index, digit] of [
    ["first", 2, "a"],
    ["second", 6, "b"],
  ] as const) {
    const item = rows.find((x) => x.thread === thread)!;
    assert.equal(item.inputs?.[0].sha256, digit.repeat(64));
    assert.equal(item.dispatchIndex, index);
    assert.equal(item.output, undefined);
  }
});
