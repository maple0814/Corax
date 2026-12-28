import { test } from "node:test";
import assert from "node:assert/strict";
import { conversationScope as monitorScope } from "../src/app/window-selection.js";
import {
  rememberMonitor,
  selectedMonitor,
  type MonitorSelections,
} from "../src/features/workbench/monitor-selection.js";
import {
  instanceTree,
  monitorRows,
} from "../src/features/workbench/instance-tree.js";
import { retryFixture } from "./workflow-retry-fixture.js";

test("a pending retry cannot displace a running sibling in either default view", () => {
  const rows = (through: number) =>
    instanceTree(retryFixture(through).instances!).order;
  for (const hide of [true, false]) {
    const view = (n: number, selected?: string) =>
      monitorRows(rows(n), selected, hide, false, false);
    assert.equal(view(8).item?.turn, "other");
    assert.equal(view(6).item?.turn, "other");
    assert.equal(view(7).item?.turn, "other");
    assert.equal(view(1).item?.key, "run:a:1");
    assert.equal(view(5).item?.turn, "one");
    assert.equal(view(9).item?.turn, "two");
    assert.equal(view(8, "run:a:2").item?.state, "waiting");
    assert.equal(view(9, "run:b:1").item?.turn, "other");
    assert.equal(view(8, "run:a:1").item?.turn, hide ? undefined : "one");
    assert.equal(view(8, "missing").item, undefined);
    assert.equal(view(12).item?.turn, hide ? undefined : "one");
  }
  const stopping = rows(6).find((x) => x.state === "stopping")!;
  const waiting = rows(8).find((x) => x.state === "waiting")!;
  const running = rows(8).find((x) => x.state === "running")!;
  const order = [waiting, stopping, { ...running, role: "child" as const }];
  const visible = monitorRows(order, undefined, false, true, false);
  assert.deepEqual(visible.rows, [waiting, stopping]);
  assert.equal(visible.item, stopping);
});

test("return to an earlier attempt without transferring controls to a live sibling or a reused key", () => {
  const c = retryFixture(8);
  const scope = monitorScope("/a/project", c)!;
  assert(scope);
  const choices = rememberMonitor(new Map(), scope, c.instances!, "run:a:1");
  const old = c.instances!.find((row) => row.key === "run:a:1")!;
  const other = c.instances!.filter((row) => row !== old);
  const resumed = retryFixture().instances!;
  const selected = selectedMonitor(choices, scope, resumed);
  assert.equal(
    monitorRows(resumed, selected, true, false, true).item?.turn,
    "one",
  );
  assert(monitorRows(resumed, selected, true, false, false).hidden);
  for (const rows of [
    [],
    other,
    [...other, { ...old, firstSeq: 96 }],
    [...other, old, old],
  ]) {
    const choice = selectedMonitor(choices, scope, rows);
    const result = monitorRows(rows, choice, false, false, true);
    assert(result.missing);
    assert(!result.item);
  }
});

test("window selections are isolated by project, group, logical thread and bounded by last explicit choice", () => {
  const c = { sessionId: "group", threadId: "root" };
  const rows = [
    { key: "same", firstSeq: 3 },
    { key: "other", firstSeq: 4 },
  ];
  const scope = monitorScope("C:\\A\\project", c)!;
  assert.equal(monitorScope("\\\\?\\C:\\a\\PROJECT", c), scope);
  assert.equal(monitorScope(undefined, c), undefined);
  assert.equal(monitorScope("/a", { sessionId: "group" }), undefined);
  let choices: MonitorSelections = rememberMonitor(
    new Map(),
    scope,
    rows,
    "same",
  );
  for (const other of [
    monitorScope("C:\\B\\project", c),
    monitorScope("C:\\A\\project", { ...c, sessionId: "other" }),
    monitorScope("C:\\A\\project", { ...c, threadId: "other" }),
  ]) {
    assert.equal(selectedMonitor(choices, other, rows), undefined);
  }
  for (let n = 0; n < 31; n++)
    choices = rememberMonitor(choices, String(n), rows, "same");
  choices = rememberMonitor(choices, scope, rows, "other");
  choices = rememberMonitor(choices, "31", rows, "same");
  assert.equal(choices.size, 32);
  assert.equal(selectedMonitor(choices, "0", rows), undefined);
  assert.equal(selectedMonitor(choices, scope, rows), "other");
});
