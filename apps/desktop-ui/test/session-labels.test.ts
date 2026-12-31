import assert from "node:assert/strict";
import test from "node:test";
import type { SessionSummary } from "@corax/protocol";
import {
  displayTitle,
  labelImport,
  sessionLabel,
  sessionRows,
} from "../src/app/session-labels.js";
import { translate } from "../src/i18n/index.js";

function session(id: string): SessionSummary {
  return {
    id,
    threadId: `thread-${id}`,
    workspace: "/alpha/project",
    status: "idle",
    createdAt: "2026-12-24T01:00:00Z",
    updatedAt: "2026-12-24T02:00:00Z",
  };
}

test("imported titles have no number suffix after reordering, rename and localization", () => {
  const a = session("a"),
    b = session("b");
  const first = labelImport(
    sessionRows([], [a]),
    a,
    "  支付\r\n  回调\u202e  ",
  );
  const both = labelImport(sessionRows(first, [b, a]), b, "支付 回调");
  const reordered = sessionRows(both, [
    { ...a, updatedAt: "2026-12-24T03:00:00Z" },
    b,
  ]);
  for (const lang of ["zh-CN", "en-US"] as const) {
    const name = (row: (typeof first)[number]) =>
      sessionLabel(row, (key) => translate(lang, key));
    assert.equal(name(first[0]), name(reordered[0]));
    assert.equal(name(both[0]), name(reordered[1]));
    assert.equal(name(both[0]), "支付 回调");
    assert.equal(name(both[1]), "支付 回调");
    assert.equal(name(sessionRows([], [a])[0]), translate(lang, "newThread"));
  }
  const changed = labelImport(reordered, a, "新题名");
  assert.equal(changed[0].importedTitle, "新题名");
  assert.equal(changed[1].importedTitle, "支付 回调");
  assert.equal(labelImport(changed, a, "\u2066\n")[0].importedTitle, undefined);
  assert.equal(displayTitle("a".repeat(161)), "");
});

test("a project, thread or creation change, list eviction and stale import cannot transfer a label", () => {
  const a = session("one");
  const prior = labelImport(sessionRows([], [a]), a, "owned");
  for (const changed of [
    { ...a, workspace: "/beta/project" },
    { ...a, threadId: "different" },
    { ...a, createdAt: "2026-12-24T02:00:00Z" },
  ]) {
    const next = sessionRows(prior, [changed]);
    assert.equal(next[0].importedTitle, undefined);
    assert.equal(labelImport(next, a, "late")[0].importedTitle, undefined);
  }
  const full = sessionRows(
    prior,
    Array.from({ length: 128 }, (_, i) => session(String(i))),
  );
  const again = sessionRows(full, [a, ...full.slice(1).reverse()]);
  assert.equal(again[0].importedTitle, undefined);
  assert.equal(new Set(again.map((row) => row.number)).size, 128);
  assert.equal(Math.max(...again.map((row) => row.number)), 128);
  const untrusted = { ...a, importedTitle: "injected", number: 22 };
  assert.equal(sessionRows([], [untrusted])[0].importedTitle, undefined);
  assert.equal(sessionRows([], [untrusted])[0].number, 1);
});

test("persisted titles replace numbered labels and stay bound to their session", () => {
  const a = { ...session("a"), title: "分析项目可用性差距" };
  const rows = sessionRows([], [a]);
  for (const lang of ["zh-CN", "en-US"] as const)
    assert.equal(
      sessionLabel(rows[0]!, (key) => translate(lang, key)),
      a.title,
    );
  const reordered = sessionRows(rows, [
    session("b"),
    { ...a, updatedAt: "2026-12-24T04:00:00Z" },
  ]);
  assert.equal(reordered[1]?.title, a.title);
  const changedThread = sessionRows(rows, [{ ...a, threadId: "other" }]);
  assert.equal(changedThread[0]?.title, undefined);
});
