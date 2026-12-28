import test from "node:test";
import assert from "node:assert/strict";
import { instanceLabel } from "../src/features/workbench/instance-label.js";
import { translate } from "../src/i18n/index.js";
import { sameNameFixture } from "./instance-label-fixture.js";
import { retryFixture } from "./workflow-retry-fixture.js";

test("only a dispatch matching the approved executor retains its API connection through termination", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const rows = sameNameFixture(id).instances!;
  assert.deepEqual(
    rows.map((x) => x.connectionId),
    [undefined, undefined, id, undefined],
  );
  assert.equal(rows[2].state, "completed");
  assert.match(
    instanceLabel(rows[2], false, (k) => translate("en-US", k)),
    /API \[11111111\] · same/,
  );
  assert(sameNameFixture().instances!.every((x) => !x.connectionId));
});

test("same thread, same model and lookalike call IDs retain distinct event references on replay", () => {
  const rows = sameNameFixture().instances!;
  assert.deepEqual(
    rows.map((r) => [r.firstSeq, r.thread, r.turn]),
    [
      [1, "root", "a-12345678"],
      [3, "root", "b-12345678"],
      [6, "call1-12345678", undefined],
      [12, "call2-12345678", undefined],
    ],
  );
  for (const language of ["zh-CN", "en-US"] as const) {
    const describe = (r: (typeof rows)[number]) =>
      instanceLabel(r, false, (k) => translate(language, k));
    const names = rows.map(describe);
    assert.equal(new Set(names).size, 4);
    assert.deepEqual(
      sameNameFixture().instances!.reverse().slice(1).map(describe),
      names.slice(0, 3).reverse(),
    );
    assert.doesNotMatch(
      names.join(),
      /call[12]-|run[12]-|a-12345678|b-12345678/,
    );
  }
});

test("a shared start separates waiting steps; later bindings, retry and termination keep their own references", () => {
  for (const n of [1, 3, 8, 9, 12]) {
    const rows = retryFixture(n).instances!;
    const labels = rows.map((r) =>
      instanceLabel(r, false, (k) => translate("en-US", k)),
    );
    assert.equal(new Set(labels).size, n < 8 ? 2 : 3);
    assert(
      labels.some((x) => x.startsWith("First event #2 · a · Attempt 1 ·")),
    );
    assert(
      labels.some((x) => x.startsWith("First event #2 · b · Attempt 1 ·")),
    );
    if (n >= 8)
      assert(
        labels.some((x) => x.startsWith("First event #9 · a · Attempt 2 ·")),
      );
  }
});
