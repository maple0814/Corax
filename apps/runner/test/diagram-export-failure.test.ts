import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  type DiagramCommand,
  isCoraxCommandResultEnvelope,
  isCoraxEvent,
  isImplementation,
} from "@corax/protocol";
import { Diagrams } from "../src/server/diagram-service.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { writeReport } from "../src/persistence/workflows.js";
import { fileDigest } from "../src/persistence/backup.js";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
import { verifyRestoredTwice } from "./fixtures/restore-copy.js";

test("render and directory failures preserve the original evidence without a second dispatch", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  const file = join(f.workspace, "privateCanary.js");
  writeFileSync(file, "function secretName(){ return true; }");
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "turn", {
    type: "turn.send",
    sessionId,
    text: "privateQuestion",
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
  assert(
    (
      await sendCommand(f, "generate", {
        type: "diagram.generate",
        basis: "latest",
        files: ["privateCanary.js"],
        sessionId,
      })
    ).ok,
  );
  const events = store.listEvents(sessionId, 0);
  const snapshot = events.events.find(
    (e) => e.type === "diagram.created",
  )?.payload;
  assert(isImplementation(snapshot));
  const id = snapshot.id;
  const renderer = new Diagrams(
    f.workspace,
    () => assert.fail("unexpected_event"),
    store,
    undefined,
    () => {
      throw Error("secretDiagnostic");
    },
  );
  const original = store.path;
  // Redirect only the fixture's report destination, not the open SQLite handle.
  Object.defineProperty(store, "path", {
    value: join(f.workspace, "missing", "history.sqlite"),
  });
  try {
    for (const view of ["sequence", "flow"] as const)
      for (const format of ["svg", "mmd"] as const) {
        const cmd: DiagramCommand = {
          type: "diagram.export",
          id,
          sessionId,
          view,
          format,
        };
        const failure = renderer.command(cmd);
        assert.deepEqual(failure, {
          ok: false,
          sessionId,
          error: { code: "report_failed", message: "Report unavailable" },
        });
        const reply = await sendCommand(f, view + format, cmd);
        assert(isCoraxCommandResultEnvelope(reply));
        assert(!reply.ok && reply.sessionId === sessionId && !reply.reportName);
        assert.deepEqual(reply.error, failure.error);
        assert.doesNotMatch(
          JSON.stringify(reply),
          /privateCanary|secretName|privateQuestion|secretDiagnostic|\/Users\//,
        );
        assert.equal(
          renderer.command({ ...cmd, id: "missing" }).sessionId,
          undefined,
        );
      }
  } finally {
    Object.defineProperty(store, "path", { value: original });
  }
  assert(
    !readdirSync(dirname(original)).some((name) => name.startsWith("report-")),
  );
  const restoredExports: string[] = [];
  verifyRestoredTwice(store, (restored) => {
    const diagrams = new Diagrams(
      f.workspace,
      () => assert.fail("unexpected_event"),
      restored,
    );
    const before = restored.listEvents(sessionId, 0);
    for (const view of ["sequence", "flow"] as const)
      for (const format of ["svg", "mmd"] as const) {
        const result = diagrams.command({
          type: "diagram.export",
          id,
          sessionId,
          view,
          format,
        });
        assert(result.ok && result.reportName);
        const path = join(dirname(restored.path), result.reportName);
        const body = readFileSync(path, "utf8");
        const receipt = JSON.parse(readFileSync(path + ".receipt", "utf8"));
        assert.equal(receipt.status, "created");
        assert.equal(receipt.owner, "user_data");
        assert.equal(receipt.locator, result.reportName);
        assert.equal(receipt.sha256, fileDigest(path));
        assert.doesNotMatch(
          body,
          /privateCanary|secretName|privateQuestion|secretDiagnostic|\/Users\//,
        );
        assert(
          format === "mmd"
            ? body.startsWith(
                view === "sequence" ? "sequenceDiagram\n" : "flowchart TD\n",
              )
            : body.startsWith('<svg xmlns="http://www.w3.org/2000/svg" '),
        );
        restoredExports.push(result.reportName);
      }
    assert.deepEqual(restored.listEvents(sessionId, 0), before);
    assert.deepEqual(before, events);
  });
  assert.equal(restoredExports.length, 8);
  assert.equal(new Set(restoredExports).size, 8);
  const locate = { type: "diagram.source", sessionId, id, node: 0 } as const;
  const line = await sendCommand(f, "source", locate);
  assert(
    isCoraxCommandResultEnvelope(line) &&
      line.sourceLine?.includes("secretName"),
  );
  writeFileSync(file, "function changed(){}\n");
  assert.equal(
    (await sendCommand(f, "stale", locate)).error?.code,
    "evidence_stale",
  );
  assert.deepEqual(store.listEvents(sessionId, 0), events);
  assert.equal(f.codex.turnStarts, 1);
});

for (const collision of [false, true])
  test(`report receipt after ${collision ? "a foreign temporary file" : "a digest mismatch"} preserves user data`, (t) => {
    const root = realpathSync(
      mkdtempSync(join(tmpdir(), "corax-export-receipt-")),
    );
    t.after(() => rmSync(root, { recursive: true, force: true }));
    let target = "";
    assert.throws(
      () =>
        writeReport(join(root, "history.sqlite"), "svg", "fixture", (file) => {
          target = file;
          if (collision)
            writeFileSync(file + ".receipt.tmp", "foreign", { flag: "wx" });
          else writeFileSync(file, "changed");
          return fileDigest(file);
        }),
      collision ? /EEXIST/ : /report_mismatch/,
    );
    assert.equal(
      readFileSync(target, "utf8"),
      collision ? "fixture" : "changed",
    );
    const receipt = JSON.parse(readFileSync(target + ".receipt", "utf8"));
    assert.equal(receipt.status, collision ? "planned" : "failed");
    assert.equal(receipt.owner, "user_data");
    assert.equal(join(root, receipt.locator), target);
    assert.equal(receipt.sha256, undefined);
    if (collision)
      assert.equal(readFileSync(target + ".receipt.tmp", "utf8"), "foreign");
  });
