import test from "node:test";
import assert from "node:assert/strict";
import {
  linkSync,
  lstatSync,
  mkdirSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import {
  isCoraxCommand,
  isCoraxEvent,
  isImplementation,
  isCoraxCommandResultEnvelope,
  sourceName,
  testName,
} from "@corax/protocol";
import { ApprovedFiles } from "../src/workspace/approved-files.js";
import { snapshot } from "../src/orchestration/implementation.js";
import { renderDiagram } from "../src/orchestration/diagram-export.js";
import { Diagrams } from "../src/server/diagram-service.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
import { verifyRestoredTwice } from "./fixtures/restore-copy.js";

const path = "src/支付/callback.ts";
const other = "src/退款/callback.ts";
const manual = {
  type: "diagram.generate",
  sessionId: "s",
  basis: "latest",
  files: [path, other],
} as const;

test("manual diagram paths do not grant artifact, execution or test scope", () => {
  assert(isCoraxCommand(manual));
  assert(
    isCoraxCommand({
      ...manual,
      files: ["lib/".repeat(16) + "file.tsx", "服务 端/回调.mjs"],
    }),
  );
  assert(!sourceName(path) && !testName("src/flow.test.js"));
  for (const name of [
    "lib/".repeat(17) + "file.ts",
    "/repo/a.js",
    "a/../b.js",
    "a/./b.ts",
    "src//b.ts",
    "a/b.ts/",
    "a/.corax/b.js",
    "node_modules/pkg/a.js",
    "x/NODE_MODULES/f.js",
    "a/con/x.js",
    "x./f.js",
    "foo\\bar.ts",
    "foo/bar.ts:stream",
    "a/b.json",
    "C:/x.js",
  ])
    assert(!isCoraxCommand({ ...manual, files: [name] }), name);
  assert(!isCoraxCommand({ ...manual, files: [path, path] }));
  assert(!isCoraxCommand({ ...manual, directoryDigest: "a".repeat(64) }));
});

test("nested static analysis excludes directory aliases, linked files and unselected native changes", async (t) => {
  const f = await openFixture();
  t.after(() => f.close());
  const root = new ApprovedFiles(f.workspace);
  const source = join(f.workspace, "src");
  mkdirSync(source);
  const sibling = join(f.projectRoot, "external");
  mkdirSync(sibling);
  writeFileSync(join(sibling, "code.js"), "outside();");
  symlinkSync(sibling, join(source, "external"), "junction");
  symlinkSync(source, join(f.workspace, "alias"), "junction");
  writeFileSync(join(source, "normal.js"), "import './other.js';\nnormal();");
  writeFileSync(join(source, "other.js"), "unselected();");
  linkSync(join(sibling, "code.js"), join(source, "link.js"));
  writeFileSync(join(source, "long.js"), "x".repeat(32769));
  const pinned = lstatSync(join(source, "other.js"), { bigint: true });
  const reader = new ApprovedFiles(source);
  assert.throws(() => reader.read("normal.js", pinned), /invalid_input/);
  const files = new Map([["src/normal.js", 9]]);
  const basis = { id: "turn", status: "completed", files } as const;
  assert.throws(() => root.read("src/normal.js"), /invalid_scope/);
  assert.throws(() => root.requireVacant(["src/new.ts"]), /invalid_scope/);
  assert.deepEqual(snapshot(root, "s", basis, []).files, []);
  const captured = new Map<string, string>();
  const result = snapshot(
    root,
    "s",
    basis,
    [
      "src/external/code.js",
      "alias/normal.js",
      "src/link.js",
      "src/long.js",
      "src/absent.ts",
      "src/normal.js",
    ],
    captured,
  );
  assert.deepEqual([...captured.keys()], ["src/normal.js"]);
  assert.deepEqual(result.gaps, ["source_missing"]);
  assert.deepEqual(
    result.actions.map((a) => a.to),
    ["normal"],
  );
  assert.equal(result.files[0].evidence, 9);
  assert(!JSON.stringify(result).includes("outside"));
});

test("two same-name sources retain separate lines and patches across replacement and restored history", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  const file = join(f.workspace, path),
    dir = join(f.workspace, "src", "支付");
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(f.workspace, "src", "退款"));
  const v1 = "function pay() {\n  credit();\n}",
    v2 = v1.replace("credit();", "if (seen()) return;\n  credit();");
  writeFileSync(file, v1);
  writeFileSync(join(f.workspace, other), "function refund() { cancel(); }");
  const { sessionId, threadId } = await sendCommand(f, "create", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "turn", {
    type: "turn.send",
    sessionId,
    text: "analyse",
  });
  assert(turnId);
  const done = waitForMessage(
    f.socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
  );
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  await done;
  const generate = async (id: string) => {
    assert(
      (await sendCommand(f, id, { ...manual, sessionId, files: [path, other] }))
        .ok,
    );
    const report = store
      .listEvents(sessionId, 0)
      .events.map((e) => e.payload)
      .filter(isImplementation)
      .at(-1)!;
    assert.deepEqual(
      report.files.map((f) => f.path),
      [path, other],
    );
    assert.notEqual(
      report.files[0].directoryDigest,
      report.files[1].directoryDigest,
    );
    assert(report.files.every((f) => f.evidence === null && f.step === null));
    return report;
  };
  const a = await generate("first");
  writeFileSync(file, v2);
  const b = await generate("second");
  assert.notEqual(a.id, b.id);
  assert.equal(a.files[0].directoryDigest, b.files[0].directoryDigest);
  const info = b.files[0];
  for (const bad of [
    { directoryDigest: undefined },
    { directoryDigest: "bad" },
    { step: "fake" },
    { path: "fake.ts" },
    { path: "../fake.ts" },
  ])
    assert(
      !isImplementation({ ...b, files: [{ ...info, ...bad }, b.files[1]] }),
    );
  for (const view of ["sequence", "flow"] as const)
    for (const format of ["svg", "mmd"] as const)
      assert.doesNotMatch(
        renderDiagram(b, view, format),
        /支付|退款|callback|credit|cancel/,
      );
  const target = {
    sessionId,
    id: b.id,
    node: b.actions.findIndex((row) => row.to === "seen"),
  };
  assert(target.node >= 0);
  const source = { ...target, type: "diagram.source" } as const;
  const line = await sendCommand(f, "read", source);
  assert(
    isCoraxCommandResultEnvelope(line) &&
      line.sourceLine?.includes("if (seen()) return;"),
  );
  const patch = { ...target, type: "diagram.diff", previous: a.id } as const;
  const result = await sendCommand(f, "compare", patch);
  assert(isCoraxCommandResultEnvelope(result) && result.sourceDiff);
  assert.deepEqual(
    result.sourceDiff.changes.map((c) => c.text),
    ["  if (seen()) return;"],
  );
  const review = {
    ...target,
    type: "diagram.review",
    decision: "accepted",
  } as const;
  assert((await sendCommand(f, "confirm", review)).ok);
  renameSync(dir, dir + "-old");
  mkdirSync(dir);
  writeFileSync(file, v2);
  const last = store.latestSequence();
  for (const cmd of [source, review, patch])
    assert.equal(
      (await sendCommand(f, "replaced-" + cmd.type, cmd)).error?.code,
      "evidence_stale",
    );
  assert.equal(store.latestSequence(), last);
  const c = await generate("new-dir");
  assert.notEqual(c.id, b.id);
  assert.equal(c.files[0].digest, info.digest);
  assert.notEqual(c.files[0].directoryDigest, info.directoryDigest);
  assert.equal(
    (
      await sendCommand(f, "different-directories", {
        ...patch,
        id: c.id,
        previous: b.id,
      })
    ).error?.code,
    "evidence_stale",
  );
  verifyRestoredTwice(store, (copy) => {
    const service = new Diagrams(
      f.workspace,
      () => assert.fail("no new events"),
      copy,
    );
    assert.equal(service.command(source).error?.code, "evidence_stale");
    assert.equal(
      service.command({ ...source, id: c.id }).sourceLine,
      "  if (seen()) return;",
    );
    assert.match(
      service.command({
        ...source,
        node: b.actions.findIndex((x) => x.to === "cancel"),
      }).sourceLine!,
      /refund/,
    );
    assert(
      !JSON.stringify(copy.listEvents(sessionId, 0)).includes(
        "if (seen()) return;",
      ),
    );
  });
  assert.equal(f.codex.turnStarts, 1);
});
