import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import {
  flowLinks,
  sequenceLayout,
  isImplementation,
  isCoraxCommandResultEnvelope,
  type CoraxEvent,
  type Implementation,
} from "@corax/protocol";
import { openFixture, sendCommand } from "./fixtures/runner-server.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { checksum } from "../src/workspace/approved-files.js";
import { Diagrams } from "../src/server/diagram-service.js";
import { reopenExport } from "./fixtures/diagram-reopen.js";
import { paymentExpectations } from "./fixtures/payment-expectations.js";
import { verifyRestoredTwice } from "./fixtures/restore-copy.js";

import {
  paymentFailureFiles,
  paymentFiles,
  service,
} from "./fixtures/payment-files.js";

function checkPaymentCases(
  output: string,
  v2: boolean,
  notifyFailure: boolean,
) {
  assert.deepEqual(output.match(/^(?:not )?ok .*$/gm), [
    "ok 1 - signature",
    "ok 2 - first",
    v2 ? "ok 3 - duplicate" : "not ok 3 - duplicate",
    ...(notifyFailure ? ["ok 4 - notify failure queues once"] : []),
  ]);
  assert.match(output, v2 ? /^# fail 0$/m : /^# fail 1$/m);
  if (!v2) {
    assert.match(output, /expected: 'duplicate'/);
    assert.match(output, /actual: 'ok'/);
  }
}

test("F2 notification failure queues the event in both service versions", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "corax-f2-notify-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const version of [1, 2]) {
    const root = join(cwd, `v${version}`);
    const files = paymentFailureFiles(version === 2);
    mkdirSync(root);
    for (const [name, text] of Object.entries(files))
      writeFileSync(join(root, name), text);
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const result = spawnSync(
      process.execPath,
      ["--test", "--test-reporter=tap", "payment.test.mjs"],
      {
        cwd: root,
        env,
        encoding: "utf8",
        timeout: 10_000,
      },
    );
    assert.equal(result.status, version === 1 ? 1 : 0, result.stderr);
    checkPaymentCases(result.stdout, version === 2, true);
  }
});

test("F2 notification failure links its executed receipt to a saved and restored implementation report", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  const cwd = f.workspace;
  const files = paymentFailureFiles(true);
  const paths = Object.keys(files).slice(0, 4);
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: join(f.projectRoot, "empty.gitconfig"),
  };
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(cwd, name), text);
  const { sessionId, threadId } = await sendCommand(f, "failure-session", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "failure-turn", {
    type: "turn.send",
    sessionId,
    text: "verify notification failure and queueing",
  });
  assert(turnId);
  const command = {
    type: "commandExecution",
    id: "notify-failure-tests",
    command: "node --test payment.test.mjs",
  };
  const notify = (method: string, item: Record<string, unknown>) =>
    f.codex.emitNotification(method, { turnId, threadId, item });
  notify("item/started", { ...command, status: "inProgress" });
  const result = spawnSync(process.execPath, ["--test", "payment.test.mjs"], {
    cwd,
    env: { ...env, NODE_OPTIONS: "--test-reporter=tap" },
    encoding: "utf8",
    timeout: 10_000,
  });
  assert.equal(result.status, 0, result.stderr);
  checkPaymentCases(result.stdout, true, true);
  notify("item/completed", {
    ...command,
    status: "completed",
    exitCode: result.status,
  });
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });

  assert(
    (
      await sendCommand(f, "failure-diagram", {
        type: "diagram.generate",
        basis: turnId,
        sessionId,
        files: paths,
      })
    ).ok,
  );
  const before = store.listEvents(sessionId, 0);
  const report = before.events
    .map((event) => event.payload)
    .filter(isImplementation)
    .at(-1);
  assert(report && report.basis === turnId);
  const receipt = before.events.find(
    (event) =>
      event.type === "activity.updated" &&
      event.turnId === turnId &&
      event.itemId === command.id &&
      event.payload.exitCode === 0,
  );
  assert(receipt);
  assert.deepEqual(report.tests, [
    { seq: receipt.seq, path: "payment.test.mjs", exitCode: 0 },
  ]);
  assert.deepEqual(
    report.actions.map(
      (row) => `${row.file + 1}:${row.line} ${row.kind} ${row.to}`,
    ),
    [
      "1:2 entry callback",
      "1:3 condition not.valid",
      "1:3 throw unknown",
      "1:4 await settle",
      "1:4 return unknown",
      "2:3 entry settle",
      "2:4 call seen",
      "2:4 condition seen",
      "2:4 return unknown",
      "2:5 call credit",
      "2:6 await notify",
      "2:6 catch error",
      "2:6 call queue",
      "2:7 return unknown",
      "3:2 entry seen",
      "3:2 call entries.includes",
      "3:2 return entries.includes",
      "3:3 entry credit",
      "3:3 call entries.push",
      "4:2 entry notify",
      "4:2 throw unknown",
      "4:3 entry queue",
      "4:3 call queued.push",
    ],
  );
  assert.deepEqual(
    flowLinks(report.actions)
      .filter((link) => link.label === "error")
      .map((link) => [link.start, link.end]),
    [[10, 11]],
  );
  const notifyThrow = report.actions.findIndex(
    (row) => row.file === 3 && row.kind === "throw",
  );
  const queueCall = report.actions.findIndex(
    (row) => row.file === 3 && row.to === "queued.push",
  );
  assert(notifyThrow >= 0 && queueCall >= 0);
  for (const [node, sourceLine] of [
    [
      notifyThrow,
      "export async function notify(id) { throw new Error('notify'); }",
    ],
    [queueCall, "export function queue(id) { queued.push(id); }"],
  ] as const) {
    const located = await sendCommand(f, `failure-source-${node}`, {
      type: "diagram.source",
      sessionId,
      id: report.id,
      node,
    });
    assert(isCoraxCommandResultEnvelope(located) && located.ok);
    assert.equal(located.sourceLine, sourceLine);
  }

  const exported = await sendCommand(f, "failure-flow-export", {
    type: "diagram.export",
    sessionId,
    id: report.id,
    view: "flow",
    format: "mmd",
  });
  assert(
    isCoraxCommandResultEnvelope(exported) &&
      exported.ok &&
      exported.reportName,
  );
  const exportPath = join(dirname(store.path), exported.reportName);
  const body = readFileSync(exportPath, "utf8");
  const exportReceipt = JSON.parse(
    readFileSync(exportPath + ".receipt", "utf8"),
  );
  assert.equal(exportReceipt.status, "created");
  assert.equal(exportReceipt.owner, "user_data");
  assert.equal(exportReceipt.sha256, checksum(body));
  assert.match(body, /N11\[12 catch F2 L6\]/);
  assert.match(body, /N12\[13 call F2 L6\]/);
  assert.match(body, /N10 -->\|error\| N11/);
  assert.match(body, /N11 -->\|next\| N12/);

  verifyRestoredTwice(store, (copy) => {
    const restored = copy.listEvents(sessionId, 0);
    const reports = restored.events
      .map((event) => event.payload)
      .filter(isImplementation);
    assert.deepEqual(reports, [report]);
    const diagrams = new Diagrams(
      cwd,
      () => assert.fail("unexpected event"),
      copy,
    );
    for (const node of [notifyThrow, queueCall]) {
      const result = diagrams.command({
        type: "diagram.source",
        id: report.id,
        sessionId,
        node,
      });
      assert(result.ok);
    }
    assert.deepEqual(copy.listEvents(sessionId, 0), restored);
  });
  assert.equal(f.codex.turnStarts, 1);
  await f.stopRunner();
});

test("F2 isolated Git V1/V2: local Node test failure and fix, recorded command receipts, no inferred coverage", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  const cwd = f.workspace;
  const files = paymentFiles();
  const env = {
    PATH: process.env.PATH,
    SystemRoot: process.env.SystemRoot,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: join(f.projectRoot, "empty.gitconfig"),
  };
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim();
  git("init", "-q", "--template=");
  const paths = Object.keys(files);
  for (const [name, text] of Object.entries(files))
    writeFileSync(join(cwd, name), text);
  const { sessionId, threadId } = await sendCommand(f, "s", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const trees: string[] = [];
  const snapshots: Implementation[] = [];
  const reopen: (() => void)[] = [];
  for (const version of [1, 2]) {
    const v2 = version === 2;
    files["service.mjs"] = service(v2);
    writeFileSync(join(cwd, "service.mjs"), files["service.mjs"]);
    git("add", "--", ...paths);
    trees.push(git("write-tree"));
    const { turnId } = await sendCommand(f, `send${version}`, {
      type: "turn.send",
      sessionId,
      text: `inspect V${version}`,
    });
    assert(turnId);
    const testFile = "payment.test.mjs";
    const cmd = {
      type: "commandExecution",
      id: `tests${version}`,
      command:
        version === 1
          ? `node --test ${testFile}`
          : `/bin/zsh -lc 'node --test ${testFile}'`,
    };
    const notify = (method: string, item: Record<string, unknown>) =>
      f.codex.emitNotification(method, { turnId, threadId, item });
    notify("item/started", { ...cmd, status: "inProgress" });
    // Run the fixed inner command directly. The V2 adapter notification
    // exercises the shell wrapper reported by Codex, not a second test run.
    const result = spawnSync(process.execPath, ["--test", testFile], {
      cwd,
      env: { ...env, NODE_OPTIONS: "--test-reporter=tap" },
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(result.status, v2 ? 0 : 1);
    checkPaymentCases(result.stdout, v2, false);
    notify("item/completed", {
      ...cmd,
      status: v2 ? "completed" : "failed",
      exitCode: result.status,
    });
    notify("item/completed", {
      ...cmd,
      id: "lookalike",
      command: "echo node --test fake.test.mjs",
      status: "completed",
      exitCode: 0,
    });
    f.codex.emitNotification("turn/completed", {
      threadId,
      turn: { id: turnId, status: "completed" },
    });
    assert(
      (
        await sendCommand(f, `draw${version}`, {
          type: "diagram.generate",
          basis: turnId,
          sessionId,
          files: paths.slice(0, 4),
        })
      ).ok,
    );
    const events: CoraxEvent[] = store.listEvents(sessionId, 0).events;
    const report: Implementation | undefined = events
      .map((e) => e.payload)
      .filter(isImplementation)
      .at(-1);
    assert(report && report.basis === turnId);
    snapshots.push(report);
    const receipt = events.find(
      (e) =>
        e.type === "activity.updated" &&
        e.turnId === turnId &&
        e.itemId === cmd.id &&
        e.payload.exitCode === result.status,
    );
    assert(receipt);
    assert.deepEqual(report.tests, [
      { seq: receipt.seq, path: testFile, exitCode: result.status },
    ]);
    assert.equal(
      isImplementation({
        ...report,
        tests: [{ seq: receipt.seq, path: "../other.test.mjs", exitCode: 0 }],
      }),
      false,
    );
    assert.deepEqual(
      report.files.map((x) => x.digest),
      Object.values(files).slice(0, 4).map(checksum),
    );
    const expected = paymentExpectations(v2);
    expected.check(report);
    const rows = report.actions;
    assert.deepEqual(
      flowLinks(rows).map((l) => [l.start, l.label, l.end].join(" ")),
      expected.edges,
    );
    const seq = sequenceLayout(rows);
    assert.deepEqual(
      seq.names.map((name, i) =>
        seq.files[i] === undefined ? name : [seq.files[i]! + 1, name].join(":"),
      ),
      expected.participants,
    );
    assert.deepEqual(
      seq.messages.map(
        (m) => "P" + m.from + (m.reply ? "-->>" : "->>") + "P" + m.to,
      ),
      expected.spec.messages,
    );
    for (const [node, row] of rows.entries()) {
      const result = await sendCommand(f, "locate-" + version + "-" + node, {
        type: "diagram.source",
        sessionId,
        id: report.id,
        node,
      });
      assert(isCoraxCommandResultEnvelope(result) && result.ok);
      assert.equal(
        result.sourceLine,
        Object.values(files)[row.file].split("\n")[row.line - 1],
      );
    }
    for (const view of ["sequence", "flow"] as const)
      for (const format of ["svg", "mmd"] as const) {
        const result = await sendCommand(f, view + format + version, {
          type: "diagram.export",
          sessionId,
          id: report.id,
          view,
          format,
        });
        assert(
          isCoraxCommandResultEnvelope(result) &&
            result.ok &&
            result.reportName,
        );
        const path = join(dirname(store.path), result.reportName);
        reopen.push(() => reopenExport(path, view, format, expected.spec));
      }
    assert(!("coverage" in report));
  }
  assert.notEqual(trees[0], trees[1]);
  assert.equal(git("diff", "--name-only", ...trees), "service.mjs");
  assert.match(
    git("diff", ...trees, "--", "service.mjs"),
    /\+ {2}if \(seen\(id\)\)/,
  );
  verifyRestoredTwice(store, (copy) => {
    const before = copy.listEvents(sessionId, 0);
    const reports = before.events
      .map((e) => e.payload)
      .filter(isImplementation);
    assert.deepEqual(reports, snapshots);
    const diagrams = new Diagrams(
      cwd,
      () => assert.fail("unexpected event"),
      copy,
    );
    for (const [version, report] of reports.entries()) {
      let stale = 0;
      for (const [node, row] of report.actions.entries()) {
        const result = diagrams.command({
          type: "diagram.source",
          id: report.id,
          sessionId,
          node,
        });
        const path = paths[row.file];
        if (version === 0 && path === "service.mjs") {
          assert(!result.ok && result.error?.code === "evidence_stale");
          assert.equal(result.sourceLine, undefined);
          stale++;
        } else {
          assert(result.ok);
          assert.equal(
            result.sourceLine,
            Object.values(files)[row.file].split("\n")[row.line - 1],
          );
        }
      }
      assert.equal(stale > 0, version === 0);
    }
    assert.deepEqual(copy.listEvents(sessionId, 0), before);
    assert.equal(git("diff", "--name-only", trees[1], "--", ...paths), "");
  });
  assert.equal(f.codex.turnStarts, 2);
  await f.stopRunner();
  assert.equal(reopen.length, 8);
  for (const check of reopen) check();
});
