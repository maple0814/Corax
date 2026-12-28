import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultPolicy,
  isImplementation,
  type CoraxEvent,
} from "@corax/protocol";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { openFixture, sendCommand } from "./fixtures/runner-server.js";

for (const confirmed of [true, false]) {
  test(`native activity overflow marks only the affected report, confirmed change: ${confirmed}`, async (t) => {
    let store!: SqliteStore;
    const f = await openFixture((s) => {
      store = s;
    });
    t.after(() => f.close());
    let calls = 0;
    f.codex.generateCandidate = async () => {
      calls++;
      throw new Error("unexpected_reporter");
    };
    assert(
      (
        await sendCommand(f, "configure", {
          type: "policy.set",
          policy: { ...defaultPolicy, report: "changes" },
        })
      ).ok,
    );
    const { sessionId, threadId } = await sendCommand(f, "new", {
      type: "session.create",
    });
    assert(sessionId && threadId);
    for (const overflow of [true, false]) {
      const { turnId } = await sendCommand(f, `start-${overflow}`, {
        type: "turn.send",
        sessionId,
        text: "inspect",
      });
      assert(turnId);
      const note = (item: Record<string, unknown>) =>
        f.codex.emitNotification("item/completed", { threadId, turnId, item });
      const change = (id: string) => ({
        type: "fileChange",
        id,
        status: "completed",
        changes: [{ path: `${id}.js`, kind: { type: "update" } }],
      });
      const check = (id: string, command: string) => ({
        type: "commandExecution",
        id,
        command,
        status: "completed",
        exitCode: 0,
      });
      note(check("test", "node --test receipt.test.js"));
      for (let i = 1; i < 32; i++)
        note(
          i === 31 && confirmed
            ? change("known")
            : check(`check-${i}`, "echo ok"),
        );
      if (overflow) {
        note(change("omitted"));
        note(check("skipped", "node --test skipped.test.js"));
      }
      for (let i = 0; i < 2; i++)
        f.codex.emitNotification("turn/completed", {
          threadId,
          turn: { id: turnId, status: "completed" },
        });
      const list = (): CoraxEvent[] => store.listEvents(sessionId, 0).events;
      const reports = () =>
        list()
          .map((e) => e.payload)
          .filter(isImplementation)
          .filter((r) => r.basis === turnId);
      const items = list().filter(
        (e) => e.type === "activity.updated" && e.turnId === turnId,
      );
      assert.equal(
        items.filter((e) => e.payload.kind === "diagnostic").length,
        Number(overflow),
      );
      assert.equal(items.length, 32 + Number(overflow));
      assert.equal(reports().length, Number(confirmed));
      assert(
        (
          await sendCommand(f, `manual-${overflow}`, {
            type: "diagram.generate",
            basis: "latest",
            files: [],
            sessionId,
          })
        ).ok,
      );
      assert.equal(reports().length, 1);
      const [report] = reports();
      assert.equal(report.status, "completed");
      assert.equal(report.changes, Number(confirmed));
      assert.deepEqual(report.files, []);
      assert.deepEqual(report.tests, [
        { seq: items[0].seq, path: "receipt.test.js", exitCode: 0 },
      ]);
      assert.equal(report.gaps.includes("evidence_incomplete"), overflow);
      assert.doesNotMatch(JSON.stringify(report), /omitted|skipped\.test/);
    }
    assert.equal(f.codex.turnStarts, 2);
    assert.equal(calls, 0);
  });
}

test("automatic and manual native reports flag unresolved tests without guessing results or calling a reporter", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  let calls = 0;
  f.codex.generateCandidate = async () => {
    calls++;
    throw new Error("unexpected_reporter");
  };
  assert(
    (
      await sendCommand(f, "configure", {
        type: "policy.set",
        policy: { ...defaultPolicy, report: "changes" },
      })
    ).ok,
  );
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  for (const scenario of [
    "missing",
    "unfinished",
    "truncated",
    "complete",
  ] as const) {
    const { turnId } = await sendCommand(f, scenario, {
      type: "turn.send",
      sessionId,
      text: "inspect",
    });
    assert(turnId);
    const command =
      scenario === "truncated"
        ? "node --test private.test.js " + "x".repeat(2100)
        : "node --test check.test.js";
    const item = { type: "commandExecution", id: "test", command };
    f.codex.emitNotification("item/started", {
      threadId,
      turnId,
      item: { ...item, status: "inProgress" },
    });
    if (scenario !== "unfinished")
      f.codex.emitNotification("item/completed", {
        threadId,
        turnId,
        item: {
          ...item,
          status: "completed",
          exitCode: scenario === "missing" ? null : 0,
        },
      });
    f.codex.emitNotification("item/completed", {
      threadId,
      turnId,
      item: {
        type: "fileChange",
        id: "file",
        status: "completed",
        changes: [{ path: "changed.js", kind: { type: "update" } }],
      },
    });
    f.codex.emitNotification("turn/completed", {
      threadId,
      turn: { id: turnId, status: "completed" },
    });
    const events = (): CoraxEvent[] => store.listEvents(sessionId, 0).events;
    const reports = () =>
      events()
        .map((event) => event.payload)
        .filter(isImplementation)
        .filter((report) => report.basis === turnId);
    assert.equal(reports().length, 1);
    const [report] = reports();
    assert.equal(report.status, "completed");
    assert.equal(report.changes, 1);
    assert.equal(
      report.gaps.includes("evidence_incomplete"),
      scenario !== "complete",
      scenario,
    );
    if (scenario === "complete") {
      const end = events().find(
        (event) =>
          event.turnId === turnId &&
          event.type === "activity.updated" &&
          event.payload.kind === "command" &&
          event.payload.status === "completed",
      );
      assert(end);
      assert.deepEqual(report.tests, [
        { seq: end.seq, path: "check.test.js", exitCode: 0 },
      ]);
    } else assert.equal(report.tests, "unknown");
    assert.doesNotMatch(JSON.stringify(report), /private\.test|node --test/);
    assert(
      (
        await sendCommand(f, "manual-" + scenario, {
          type: "diagram.generate",
          basis: "latest",
          files: [],
          sessionId,
        })
      ).ok,
    );
    assert.deepEqual(reports(), [report]);
  }
  assert.equal(calls, 0);
  assert.equal(f.codex.turnStarts, 4);
});
