import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, renameSync, linkSync, mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import {
  flowLinks,
  sequenceLayout,
  isCoraxEvent,
  isCoraxCommand,
  isImplementation,
  isCoraxCommandResultEnvelope,
} from "@corax/protocol";
import { analyzeSource } from "../src/orchestration/source-analysis.js";
import { ApprovedFiles, checksum } from "../src/workspace/approved-files.js";
import { snapshot, locate } from "../src/orchestration/implementation.js";
import { renderDiagram } from "../src/orchestration/diagram-export.js";
import { Diagrams } from "../src/server/diagram-service.js";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { verifyRestoredTwice } from "./fixtures/restore-copy.js";
import { reopenExport, verifyStaticSvg } from "./fixtures/diagram-reopen.js";

const v1 = `export async function callback(id, signature, ledger, notify) {
 if (!verify(signature)) throw new Error('bad signature');
 ledger.credit(id);
 try { await notify(id); } catch (error) { queue.retry(id); }
 return true;
}`;
const v2 = v1.replace(
  " ledger.credit(id);",
  ` if (ledger.has(id)) return false;
 ledger.credit(id);`,
);

test("F2 static control flow separates signature rejection, duplicate return, credit and the untested notification failure", () => {
  const old = analyzeSource(v1, 0, "payment.js");
  assert(!old.some((a) => a.to === "ledger.has"));
  const rows = analyzeSource(v2, 0, "payment.js");
  assert.deepEqual(
    rows.map((r) => [r.kind, r.line]),
    [
      ["entry", 1],
      ["call", 2],
      ["condition", 2],
      ["throw", 2],
      ["call", 3],
      ["condition", 3],
      ["return", 3],
      ["call", 4],
      ["await", 5],
      ["catch", 5],
      ["call", 5],
      ["return", 6],
    ],
  );
  const links = flowLinks(rows);
  const targets = (start: number) =>
    links.filter((l) => l.start === start).map((l) => [l.label, l.end]);
  assert.deepEqual(targets(2), [
    ["yes", 3],
    ["no", 4],
  ]);
  assert.deepEqual(targets(3), []);
  assert.deepEqual(targets(5), [
    ["yes", 6],
    ["no", 7],
  ]);
  assert.deepEqual(targets(6), []);
  assert.deepEqual(targets(7), [["next", 8]]);
  assert.deepEqual(targets(8), [
    ["error", 9],
    ["next", 11],
  ]);
  assert.deepEqual(targets(9), [["next", 10]]);
  assert.deepEqual(targets(11), []);
  const { names, messages } = sequenceLayout(rows);
  assert.deepEqual(
    [names[messages[8].from], names[messages[8].to]],
    ["callback", "notify"],
  );
  assert.equal(names[messages[6].to], "caller");
  assert(messages[6].reply);
  assert.throws(
    () => analyzeSource("x();".repeat(182), 0, "a.ts"),
    /source_limit/,
  );
});

test("short-circuit guards skip the right call and rejoin, including nested alternatives and caught failures", () => {
  const rows = analyzeSource(
    `function pay(ok, ready) {
    try { ok && (ready || charge()); } catch (e) { recover(); }
    return finish();
  }`,
    0,
    "callback.js",
  );
  const links = flowLinks(rows);
  const targets = (start: number) =>
    links
      .filter((l) => l.start === start)
      .map((l) => [l.label, rows[l.end].kind, rows[l.end].to]);
  assert.deepEqual(targets(1), [
    ["yes", "condition", "ready"],
    ["no", "call", "finish"],
  ]);
  assert.deepEqual(targets(2), [
    ["yes", "call", "finish"],
    ["no", "otherwise", "ready"],
  ]);
  assert.deepEqual(targets(3), [["next", "call", "charge"]]);
  assert.deepEqual(targets(4), [
    ["error", "catch", "e"],
    ["next", "call", "finish"],
  ]);
  assert.deepEqual(targets(6), [["next", "call", "finish"]]);
  assert.deepEqual(targets(8), []);
});

test("unsupported conditions and iterative control flow keep a partial source result", () => {
  const examples = [
    [
      "comparison guard",
      "function pay(balance) { start(); if (balance > 0) credit(); else reject(); finish(); }",
      false,
    ],
    [
      "while loop",
      "function pay(ready) { start(); while (ready) { charge(); } finish(); }",
      true,
    ],
    [
      "for loop",
      "function pay(items) { start(); for (const item of items) charge(item); finish(); }",
      true,
    ],
    [
      "do while loop",
      "function pay(ready) { start(); do { charge(); } while (ready); finish(); }",
      true,
    ],
    [
      "switch branches",
      "function pay(code) { start(); switch (code) { case 1: credit(); break; default: reject(); } finish(); }",
      true,
    ],
    [
      "labeled block",
      "function pay() { start(); outer: { charge(); } finish(); }",
      true,
    ],
    [
      "dynamic scope",
      "function pay(scope) { start(); with (scope) { charge(); } finish(); }",
      true,
    ],
  ] as const;

  for (const [label, source, discardsFile] of examples) {
    let isPartial = false;
    const rows = analyzeSource(source, 0, "payment.js", () => {
      isPartial = true;
    });
    assert.equal(isPartial, true, label);
    if (discardsFile) assert.deepEqual(rows, [], label);
    else {
      const conditions = rows.filter((row) => row.kind === "condition");
      assert.equal(conditions.length, 1, label);
      assert.equal(conditions[0].to, "unknown", label);
      assert(!rows.some((row) => row.to === "balance"), label);
    }
  }
});

test("unsupported optional calls stay partial; exported short circuits and same-line evidence keep their own targets", async (t) => {
  const f = await openFixture();
  t.after(f.close);
  const files = ["entry.js", "callback.js"];
  writeFileSync(join(f.workspace, files[0]), "start();");
  writeFileSync(
    join(f.workspace, files[1]),
    `function pay(ok) {
    ok && charge(); finish();
    ok ?? missing(); ok ||= absent(); optional?.(); service?.notify();
    audit(); try {audit();} catch (e) {recover();}
  }`,
  );
  const inputs = new ApprovedFiles(f.workspace);
  const report = snapshot(
    inputs,
    "s",
    { id: "basis", status: "completed", files: new Map() },
    files,
  );
  assert.deepEqual(report.gaps, ["source_partial"]);
  assert.deepEqual(
    report.actions.map((a) => a.to),
    [
      "start",
      "pay",
      "ok",
      "charge",
      "finish",
      "audit",
      "audit",
      "e",
      "recover",
    ],
  );
  const diagram = renderDiagram(report, "flow", "mmd");
  assert.match(diagram, /N2 -->\|yes\| N3/);
  assert.match(diagram, /N2 -->\|no\| N4/);
  assert.match(diagram, /N6 -->\|error\| N7/);
  assert.doesNotMatch(diagram, /charge|audit|missing|callback/);
  assert.match(locate(inputs, report, 6), /audit/);
  delete report.actions[6].trap;
  report.actions[5].trap = 7;
  assert.ok(isImplementation(report));
  for (const i of [5, 6])
    assert.throws(() => locate(inputs, report, i), /source_stale/);
});

test("two versions, exact locator, stale refusal, review replay and safe SVG/Mermaid across the Runner bridge", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  const file = join(f.workspace, "payment.js");
  writeFileSync(file, v1);
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "turn", {
    type: "turn.send",
    sessionId,
    text: "review",
  });
  const done = waitForMessage(
    f.socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
  );
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  await done;
  const generate = {
    type: "diagram.generate",
    sessionId,
    basis: "latest",
    files: ["payment.js"],
  } as const;
  const reports = () =>
    store
      .listEvents(sessionId, 0)
      .events.map((e) => e.payload)
      .filter(isImplementation);
  const create = (id: string) =>
    sendCommand(f, id, { ...generate, files: [...generate.files] });
  assert((await create("one")).ok);
  assert((await create("repeat")).ok);
  assert.equal(reports().length, 1);
  const first = reports()[0];
  assert.equal(first.files[0].digest, checksum(v1));
  assert(
    (
      await sendCommand(f, "missing", {
        type: "diagram.review",
        sessionId,
        id: first.id,
        node: 4,
        decision: "missing",
      })
    ).ok,
  );
  writeFileSync(file, v2);
  assert((await create("two")).ok);
  const next = reports()[1];
  assert.equal(next.tests, "unknown");
  assert.equal(next.basis, turnId);
  const locator = {
    type: "diagram.source",
    sessionId,
    id: next.id,
    node: 5,
  } as const;
  const result = await sendCommand(f, "source", locator);
  assert(isCoraxCommandResultEnvelope(result));
  assert.match(result.sourceLine!, /ledger.has/);
  const staleReview = async (requestId: string, id: string) => {
    const before = store.latestSequence();
    const reply = await sendCommand(f, requestId, {
      ...locator,
      id,
      type: "diagram.review",
      decision: "accepted",
    });
    assert.equal(reply.error?.code, "evidence_stale");
    assert.equal(store.latestSequence(), before);
  };
  assert.equal(
    (await sendCommand(f, "stale", { ...locator, id: first.id })).error?.code,
    "evidence_stale",
  );
  assert(!(await sendCommand(f, "range", { ...locator, node: 179 })).ok);
  await staleReview("obsolete-review", first.id);
  assert(
    (
      await sendCommand(f, "ok", {
        ...locator,
        type: "diagram.review",
        decision: "accepted",
      })
    ).ok,
  );
  assert.equal(f.codex.turnStarts, 1);
  assert.equal(store.latestPlan(sessionId), undefined);
  // The same completed turn can be inspected again after an intentional revert.
  writeFileSync(file, v1);
  assert((await create("revert")).ok);
  assert((await create("repeat-revert")).ok);
  const reverted = reports().at(-1)!;
  assert.equal(reports().length, 3);
  assert.notEqual(reverted.id, first.id);
  assert.equal(reverted.files[0].digest, first.files[0].digest);
  assert.deepEqual(reverted.actions, first.actions);
  await staleReview("superseded-review", next.id);
  const sameBytes = { ...locator, id: reverted.id };
  const original = join(f.projectRoot, "original");
  const retainedBackup = relative(
    f.workspace,
    join(dirname(store.path), store.backup()),
  );
  renameSync(f.workspace, original);
  try {
    mkdirSync(f.workspace);
    writeFileSync(file, v1);
    const before = store.latestSequence();
    assert.equal(
      (await sendCommand(f, "replaced-source", sameBytes)).error?.code,
      "evidence_stale",
    );
    await staleReview("replaced-review", reverted.id);
    assert.equal(
      (await create("replaced-snapshot")).error?.code,
      "evidence_stale",
    );
    verifyRestoredTwice(
      store,
      (copy) => {
        const diagrams = new Diagrams(
          f.workspace,
          () => assert.fail("unexpected event"),
          copy,
        );
        assert.equal(diagrams.command(sameBytes).error?.code, "evidence_stale");
      },
      join(original, retainedBackup),
    );
    assert.equal(store.latestSequence(), before);
  } finally {
    renameSync(f.workspace, join(f.projectRoot, "replacement"));
    renameSync(original, f.workspace);
  }
  assert((await sendCommand(f, "restored-source", sameBytes)).ok);
  assert.equal(f.codex.turnStarts, 1);
  assert.equal(
    store
      .listEvents(sessionId, 0)
      .events.filter((e) => e.type === "diagram.reviewed").length,
    2,
  );
  verifyRestoredTwice(store, (restored) => {
    assert(
      new Diagrams(
        f.workspace,
        () => assert.fail("unexpected event"),
        restored,
      ).command(sameBytes).ok,
    );
    assert.deepEqual(
      restored.listEvents(sessionId, 0),
      store.listEvents(sessionId, 0),
    );
    assert.deepEqual(restored.bindings.latest(sessionId), {
      ...store.bindings.latest(sessionId),
      state: "detached",
    });
    assert.equal(restored.latestPlan(sessionId), undefined);
  });
  const reopen: (() => void)[] = [];
  for (const view of ["sequence", "flow"] as const)
    for (const format of ["svg", "mmd"] as const) {
      const reply = await sendCommand(f, view + format, {
        type: "diagram.export",
        sessionId,
        id: next.id,
        view,
        format,
      });
      assert(isCoraxCommandResultEnvelope(reply) && reply.reportName);
      const path = join(dirname(store.path), reply.reportName);
      reopen.push(() => reopenExport(path, view, format));
    }
  renameSync(file, file + ".bak");
  const revertedLocator = { ...locator, id: reverted.id };
  await staleReview("moved-review", reverted.id);
  assert.equal(
    (await sendCommand(f, "moved", revertedLocator)).error?.code,
    "evidence_stale",
  );
  linkSync(file + ".bak", file);
  await staleReview("linked-review", reverted.id);
  assert.equal(
    (await sendCommand(f, "hardlink", revertedLocator)).error?.code,
    "evidence_stale",
  );
  const other = await sendCommand(f, "other", { type: "session.create" });
  assert(other.sessionId);
  assert(
    !(await sendCommand(f, "cross", { ...locator, sessionId: other.sessionId }))
      .ok,
  );
  for (const name of [
    "../outside.js",
    "a/../b.ts",
    "file:///a.js",
    "C:\\payment.js",
    "bad.svg",
  ])
    assert(!isCoraxCommand({ ...generate, files: [name] }));
  assert(
    !isImplementation({
      ...next,
      actions: [{ ...next.actions[0], to: "<script>" }],
    }),
  );
  assert(
    !isImplementation({ ...next, actions: Array(181).fill(next.actions[0]) }),
  );
  const svg = renderDiagram(next, "flow", "svg");
  for (const extra of [
    "<script/>",
    '<image href="file:///not-used"/>',
    '<text onload="bad()"/>',
    '<path fill="url(https://example.invalid)"/>',
  ])
    assert.throws(() =>
      verifyStaticSvg(svg.replace("</svg>", extra + "</svg>")),
    );
  await f.stopRunner();
  assert.equal(reopen.length, 4);
  for (const check of reopen) check();
});
