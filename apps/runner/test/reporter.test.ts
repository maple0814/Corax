import { approvedCheck } from "./fixtures/approved-check.js";
import assert from "node:assert/strict";
import test from "node:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  defaultPolicy,
  isCoraxEvent,
  isImplementation,
  reportModes,
} from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";

test("native change reports follow the turn setting across terminals and a shared process exit", async (t) => {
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
  let request = 0;
  const send = (command: Parameters<typeof sendCommand>[2]) =>
    sendCommand(f, `native-${++request}`, command);
  async function start(report: (typeof reportModes)[number], declined = false) {
    assert(
      (await send({ type: "policy.set", policy: { ...defaultPolicy, report } }))
        .ok,
    );
    const { sessionId, threadId } = await send({ type: "session.create" });
    assert(sessionId && threadId);
    const { turnId } = await send({
      type: "turn.send",
      sessionId,
      text: "inspect",
    });
    assert(turnId);
    const item = {
      type: "fileChange",
      id: "receipt",
      status: declined ? "declined" : "completed",
      changes: [
        {
          path: join(f.workspace, "callback.js"),
          kind: { type: "update" },
          diff: "hidden-patch",
        },
      ],
    };
    for (let i = 0; i < 2; i++)
      f.codex.emitNotification("item/completed", { threadId, turnId, item });
    const events = () => store.listEvents(sessionId, 0).events;
    const reports = () =>
      events()
        .map((e) => e.payload)
        .filter(isImplementation);
    assert.equal(reports().length, 0);
    assert.equal(
      events().filter((e) => e.type === "activity.updated").length,
      1,
    );
    return { events, reports, threadId, turnId };
  }
  for (const status of ["completed", "failed", "interrupted"]) {
    const { threadId, turnId, reports } = await start("changes");
    for (let i = 0; i < 2; i++)
      f.codex.emitNotification("turn/completed", {
        threadId,
        turn: { id: turnId, status },
      });
    assert.deepEqual(
      reports().map((r) => [r.basis, r.status, r.changes]),
      [[turnId, status, 1]],
    );
  }
  const active = await start("changes");
  const skipped = [
    await start("changes", true),
    await start("workflow"),
    await start("manual"),
  ];
  f.codex.emit("exit", { code: 23, signal: null });
  const events = active.events();
  assert.deepEqual(
    events.slice(-3).map((e) => e.type),
    ["turn.failed", "diagram.created", "runner.exited"],
  );
  assert.equal(events.at(-3)?.payload.code, "codex_process_exited");
  assert.doesNotMatch(JSON.stringify(events), /hidden-patch/);
  const [partial] = active.reports();
  assert.equal(partial.basis, active.turnId);
  assert.equal(partial.status, "failed");
  assert.equal(partial.changes, 1);
  assert.deepEqual(partial.files, []);
  assert(partial.gaps.includes("evidence_incomplete"));
  for (const other of skipped) assert.deepEqual(other.reports(), []);
  assert.equal(f.codex.turnStarts, 7);
  assert.equal(calls, 0);
});

for (const report of reportModes)
  test(`${report}: verified read, failed reporter, replay and manual regeneration preserve the run outcome`, async (t) => {
    let store!: SqliteStore;
    const f = await openFixture((s) => {
      store = s;
    });
    t.after(() => f.close());
    let calls = 0,
      prompt = "";
    f.codex.generateCandidate = async (text) => {
      calls++;
      prompt = text;
      throw new Error("unavailable");
    };
    const scope = await approvedCheck(f, store, report);
    const { sessionId } = scope;
    const terminal = waitForMessage(
      f.socket,
      (m) =>
        isCoraxEvent(m.event) &&
        m.event.type ===
          (report === "workflow" ? "workflow.assessed" : "workflow.graph"),
    );
    assert((await sendCommand(f, "run", { ...scope, type: "run.start" })).ok);
    await terminal;
    const events = () => store.listEvents(sessionId, 0).events;
    assert.equal(
      events().find((e) => e.type === "workflow.graph")?.payload.status,
      "completed",
    );
    const count = report === "workflow" ? 1 : 0;
    assert.equal(calls, count);
    assert.doesNotMatch(prompt, /privateMarker|service\.ts/);
    if (count)
      assert.equal(
        events().find((e) => e.type === "workflow.assessed")?.payload.result,
        "unavailable",
      );
    assert.equal(
      events().filter((e) => e.type === "diagram.created").length,
      count,
    );
    const make = {
      type: "diagram.generate",
      sessionId,
      basis: "latest",
      files: [],
    } as const;
    assert((await sendCommand(f, "summary", { ...make, files: [] })).ok);
    const list = events()
      .map((e) => e.payload)
      .filter(isImplementation);
    assert.equal(list.length, 1);
    assert.equal(list[0].changes, 0);
    assert.equal(list[0].files[0].step, "verify");
    assert(list[0].files[0].evidence);
    writeFileSync(join(f.workspace, "service.ts"), "other();");
    assert((await sendCommand(f, "changed", { ...make, files: [] })).ok);
    const changed = events()
      .map((e) => e.payload)
      .filter(isImplementation)
      .at(-1)!;
    assert.equal(changed.actions.length, 0);
    assert(changed.gaps.includes("source_stale"));
    assert(
      (
        await sendCommand(f, "replay", {
          type: "session.replay",
          sessionId,
          lastSeq: 0,
        })
      ).ok,
    );
    assert.equal(calls, count);
  });

test("manual partial report of an interrupted turn keeps syntax errors separate from the terminal event", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "turn", {
    type: "turn.send",
    sessionId,
    text: "inspect",
  });
  const done = waitForMessage(
    f.socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "turn.interrupted",
  );
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "interrupted" },
  });
  await done;
  writeFileSync(join(f.workspace, "broken.ts"), "function (");
  assert(
    (
      await sendCommand(f, "report", {
        type: "diagram.generate",
        sessionId,
        basis: "latest",
        files: ["broken.ts", "absent.js"],
      })
    ).ok,
  );
  const report = store.listEvents(sessionId, 0).events.at(-1)?.payload;
  assert(isImplementation(report));
  assert.equal(report.status, "interrupted");
  assert.deepEqual(report.gaps, [
    "source_invalid",
    "source_missing",
    "source_empty",
  ]);
  assert.equal(report.tests, "unknown");
  assert.equal(f.codex.turnStarts, 1);
});
