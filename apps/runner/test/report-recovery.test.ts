import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  isImplementation,
  isCoraxEvent,
  MAX_REPLAY_EVENTS,
  type CoraxEvent,
} from "@corax/protocol";
import { SqliteStore } from "../src/persistence/sqlite-store.js";
import { Diagrams } from "../src/server/diagram-service.js";
import { ApprovedFiles, checksum } from "../src/workspace/approved-files.js";

function setup(t: TestContext) {
  const workspace = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-report-recovery-")),
  );
  const path = join(workspace, "managed", "history.sqlite");
  let store = new SqliteStore(path);
  t.after(() => {
    store.close();
    rmSync(workspace, { recursive: true, force: true });
  });
  const now = new Date().toISOString();
  const sessionId = "s",
    threadId = "root";
  store.saveSession({
    id: sessionId,
    threadId,
    workspace,
    status: "idle",
    createdAt: now,
    updatedAt: now,
    contextSnapshot: { workspace },
  });
  const append = (
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    turnId?: string,
    activityId?: string,
  ) => {
    const seq = store.latestSequence() + 1;
    store.appendEvent({
      version: 1,
      eventId: `e${seq}`,
      seq,
      type,
      sessionId,
      threadId,
      turnId,
      itemId:
        type === "activity.updated" ? (activityId ?? `item${seq}`) : undefined,
      payload,
      occurredAt: now,
    });
    return seq;
  };
  const start = (id: string) =>
    append(
      "turn.started",
      { status: "running", source: "native", nativeThread: threadId },
      id,
    );
  const finishOld = () => {
    start("old");
    append(
      "activity.updated",
      {
        kind: "command",
        status: "completed",
        command: "node --test old.test.js",
        exitCode: 0,
        truncated: false,
      },
      "old",
    );
    append("turn.completed", { status: "completed" }, "old");
  };
  const recover = () => {
    store.close();
    store = new SqliteStore(path);
    store.recoverInterrupted();
  };
  const events = () => {
    const list: CoraxEvent[] = [];
    for (;;) {
      const page = store.listEvents(sessionId, list.at(-1)?.seq ?? 0);
      list.push(...page.events);
      if (!page.hasMore) return list;
    }
  };
  const service = () =>
    new Diagrams(workspace, (type, _, payload) => append(type, payload), store);
  const generate = (basis = "latest") =>
    service().command({
      type: "diagram.generate",
      sessionId,
      basis,
      files: [],
    });
  return {
    append,
    start,
    finishOld,
    recover,
    events,
    generate,
    workspace,
    service,
  };
}

test("restart detaches an orphan reporter once, not the finished reporter or the next chat", (t) => {
  const f = setup(t);
  f.finishOld();
  const identifiers = {
    runId: "run",
    revisionId: "r",
    hash: "a".repeat(64),
    model: "summary",
  };
  const bound = {
    ...identifiers,
    version: 1,
    kind: "reporter",
    phase: "bound",
    nativeThread: "external",
    nativeTurn: "assessment",
  };
  f.append("agent.observed", bound);
  f.append("workflow.assessed", {
    ...identifiers,
    result: "needs_review",
    summary: "check",
  });
  const orphan = { ...bound, runId: "second", nativeThread: "orphan" };
  f.append("agent.observed", orphan);
  f.append("agent.observed", {
    ...orphan,
    phase: "usage",
    usage: { input: 15, window: 100, total: 36 },
  });
  const before = f.events();
  f.recover();
  const after = f.events();
  assert.equal(after.length, before.length + 1);
  assert.deepEqual(after.at(-1)?.payload, { ...orphan, phase: "detached" });
  assert.equal(after.at(-1)?.turnId, undefined);
  f.recover();
  assert.deepEqual(f.events(), after);
  assert(f.generate().ok);
  assert.equal(f.events().at(-1)?.payload.basis, "old");
});

test("legacy reports without a root identity remain readable but cannot authorize a source lookup or acceptance", (t) => {
  const f = setup(t);
  f.finishOld();
  const first = f.events()[0];
  assert(isCoraxEvent(first));
  for (const workspaceDigest of [null, "x", "0".repeat(63), "A".repeat(64), 1])
    assert(
      !isCoraxEvent({
        ...first,
        payload: { ...first.payload, workspaceDigest },
      }),
    );
  const text = "function callback() { return true; }";
  writeFileSync(join(f.workspace, "callback.js"), text, { flag: "wx" });
  f.append("diagram.created", {
    version: 1,
    id: "old-diagram",
    sessionId: "s",
    basis: "old",
    source: "native",
    createdAt: new Date().toISOString(),
    status: "completed",
    files: [
      {
        path: "callback.js",
        digest: checksum(text),
        step: null,
        evidence: null,
      },
    ],
    actions: [
      {
        file: 0,
        line: 1,
        from: "callback",
        to: "callback",
        depth: 0,
        kind: "entry",
      },
    ],
    gaps: [],
    tests: "unknown",
    changes: 0,
    retries: 0,
  });
  f.recover();
  const old = f.events().at(-1)?.payload;
  assert(isImplementation(old));
  const cmd = { sessionId: "s", id: old.id, node: 0 };
  assert.equal(
    f.service().command({ ...cmd, type: "diagram.source" }).error?.code,
    "evidence_stale",
  );
  assert.equal(
    f
      .service()
      .command({ ...cmd, type: "diagram.review", decision: "accepted" }).error
      ?.code,
    "evidence_stale",
  );
  assert.equal(
    f.service().command({
      type: "diagram.generate",
      sessionId: "s",
      basis: "latest",
      files: ["callback.js"],
    }).error?.code,
    "evidence_stale",
  );
  assert.equal(f.events().length, 4);
  assert(
    f.service().command({ ...cmd, type: "diagram.review", decision: "missing" })
      .ok,
  );
  assert(
    f.service().command({
      type: "diagram.export",
      sessionId: "s",
      id: old.id,
      view: "flow",
      format: "svg",
    }).reportName,
  );
});

for (const prior of [false, true])
  test(`manual report after restart uses only the interrupted turn (prior success: ${prior})`, (t) => {
    const f = setup(t);
    if (prior) f.finishOld();
    f.start("new");
    f.append(
      "activity.updated",
      {
        kind: "file",
        status: "completed",
        changes: [{ operation: "update", path: "callback.js" }],
        truncated: false,
      },
      "new",
    );
    for (let i = 0; i < MAX_REPLAY_EVENTS; i++)
      f.append("message.delta", { delta: "partial" }, "new");
    const seq = f.append(
      "activity.updated",
      {
        kind: "command",
        status: "failed",
        command: "node --test callback.test.js",
        exitCode: 1,
        truncated: false,
      },
      "new",
    );
    f.recover();
    const recovered = f.events();
    assert.equal(recovered.at(-1)?.payload.reason, "runner_restart");
    assert(!recovered.some((e) => e.type === "diagram.created"));
    f.recover();
    assert.deepEqual(f.events(), recovered);
    assert(f.generate().ok);
    const report = f.events().at(-1)?.payload;
    assert(isImplementation(report));
    assert.equal(report.basis, "new");
    assert.equal(report.status, "interrupted");
    assert(report.gaps.includes("evidence_incomplete"));
    assert.equal(report.changes, 1);
    assert.deepEqual(report.tests, [
      { seq, path: "callback.test.js", exitCode: 1 },
    ]);
    assert(f.generate().ok);
    assert(f.generate("new").ok);
    assert.equal(f.events().length, recovered.length + 1);
    if (prior) {
      assert(f.generate("old").ok);
      assert.equal(f.events().at(-1)?.payload.basis, "old");
    }
  });

test("pending, lost-start and running requests never borrow a previous successful report", (t) => {
  const f = setup(t);
  f.finishOld();
  f.append("turn.starting", { status: "starting" });
  assert.equal(f.generate().error?.code, "report_failed");
  f.recover();
  assert.equal(f.generate().error?.code, "report_failed");
  f.start("active");
  assert.equal(f.generate().error?.code, "report_failed");
  assert(!f.events().some((e) => e.type === "diagram.created"));
  assert(f.generate("old").ok);
});

for (const count of [32, 33])
  test(`implementation evidence limits a round with ${count} valid test receipts`, (t) => {
    const f = setup(t);
    f.start("tests");
    const receipts = Array.from({ length: count }, (_, i) => {
      const path = `case-${i}.test.js`;
      const seq = f.append(
        "activity.updated",
        {
          kind: "command",
          status: "completed",
          command: `node --test ${path}`,
          exitCode: 0,
          truncated: false,
        },
        "tests",
      );
      return { seq, path, exitCode: 0 };
    });
    f.append("turn.completed", { status: "completed" }, "tests");
    assert(f.generate().ok);
    const report = f.events().at(-1)?.payload;
    assert(isImplementation(report));
    assert.equal(report.status, "completed");
    assert.deepEqual(report.tests, receipts.slice(0, 32));
    assert.equal(report.gaps.includes("evidence_incomplete"), count > 32);
    const before = f.events();
    f.recover();
    assert(f.generate("tests").ok);
    assert.deepEqual(f.events(), before);
  });

for (const [label, status, exitCode, truncated] of [
  ["success with nonzero exit", "completed", 1, false],
  ["failure with zero exit", "failed", 0, false],
  ["missing success exit", "completed", null, false],
  ["missing failure exit", "failed", null, false],
  ["negative exit", "failed", -1, false],
  ["truncated command", "completed", 0, true],
  ["unfinished test", "running", null, false],
] as const)
  test(`native report isolates an incomplete test receipt: ${label}`, (t) => {
    const f = setup(t);
    f.start("partial");
    f.append(
      "activity.updated",
      {
        kind: "command",
        status,
        command: "node --test uncertain.test.js",
        exitCode,
        truncated,
      },
      "partial",
    );
    const seq = f.append(
      "activity.updated",
      {
        kind: "command",
        status: "failed",
        command: "node --test known.test.js",
        exitCode: 2,
        truncated: false,
      },
      "partial",
    );
    f.append("turn.completed", { status: "completed" }, "partial");
    assert(f.generate().ok);
    const report = f.events().at(-1)?.payload;
    assert(isImplementation(report));
    assert.equal(report.status, "completed");
    assert.deepEqual(report.tests, [
      { seq, path: "known.test.js", exitCode: 2 },
    ]);
    assert(report.gaps.includes("evidence_incomplete"));
    const before = f.events();
    f.recover();
    assert(f.generate("partial").ok);
    assert.deepEqual(f.events(), before);
    f.finishOld();
    assert(f.generate().ok);
    const clean = f.events().at(-1)?.payload;
    assert(isImplementation(clean));
    assert.equal(clean.basis, "old");
    assert(!clean.gaps.includes("evidence_incomplete"));
    assert.deepEqual(clean.tests, [
      { seq: before.length + 2, path: "old.test.js", exitCode: 0 },
    ]);
  });

test("native test completion can cross pages without counting starts, declines or unrelated commands", (t) => {
  const f = setup(t);
  f.start("paired");
  const command = {
    kind: "command",
    command: "node --test paired.test.js",
    truncated: false,
    exitCode: null,
  };
  f.append(
    "activity.updated",
    { ...command, status: "running" },
    "paired",
    "check",
  );
  for (let i = 0; i < MAX_REPLAY_EVENTS; i++)
    f.append("message.delta", { delta: "progress" }, "paired");
  const seq = f.append(
    "activity.updated",
    { ...command, status: "completed", exitCode: 0 },
    "paired",
    "check",
  );
  f.append(
    "activity.updated",
    { ...command, status: "running" },
    "paired",
    "cancel",
  );
  f.append(
    "activity.updated",
    { ...command, status: "declined" },
    "paired",
    "cancel",
  );
  f.append(
    "activity.updated",
    { ...command, command: "echo hello", status: "completed", truncated: true },
    "paired",
  );
  f.append("turn.completed", { status: "completed" }, "paired");
  assert(f.generate().ok);
  const report = f.events().at(-1)?.payload;
  assert(isImplementation(report));
  assert.deepEqual(report.tests, [
    { seq, path: "paired.test.js", exitCode: 0 },
  ]);
  assert(!report.gaps.includes("evidence_incomplete"));
});

test("an incomplete workflow or an unrelated interruption cannot revive the previous report", (t) => {
  const f = setup(t);
  f.finishOld();
  const scope = { runId: "work", revisionId: "r", hash: "1".repeat(64) };
  f.append("run.fact", { ...scope, state: "started", index: 1 });
  assert.equal(f.generate().error?.code, "report_failed");
  f.append("run.fact", { ...scope, state: "failed", index: 2 });
  f.append("workflow.unavailable", { ...scope, code: "graph_inconsistent" });
  assert.equal(f.generate().error?.code, "report_failed");
  f.start("current");
  f.append("session.status", { status: "interrupted", reason: "other" });
  assert.equal(f.generate().error?.code, "report_failed");
  assert.equal(f.generate("current").error?.code, "report_failed");
  assert(!f.events().some((e) => e.type === "diagram.created"));
});

test("manual report pins the earlier native turn across pages, later chat, changed source and restart", (t) => {
  const f = setup(t);
  const identity = new ApprovedFiles(f.workspace).identity;
  const start = f.append(
    "turn.started",
    {
      source: "native",
      status: "running",
      nativeThread: "native",
      workspaceDigest: checksum(identity),
    },
    "fix",
  );
  const file = f.append(
    "activity.updated",
    {
      kind: "file",
      status: "completed",
      changes: [{ operation: "update", path: "service.mjs" }],
      truncated: false,
    },
    "fix",
  );
  const seq = f.append(
    "activity.updated",
    {
      kind: "command",
      status: "completed",
      command: "node --test payment.test.mjs",
      exitCode: 0,
      truncated: false,
    },
    "fix",
  );
  for (let i = 0; i < MAX_REPLAY_EVENTS; i++)
    f.append("message.delta", { delta: "progress" }, "fix");
  const end = f.append("turn.completed", { status: "completed" }, "fix");
  for (const id of ["chat", "later", "last"]) {
    f.start(id);
    f.append("turn.completed", { status: "completed" }, id);
  }
  f.recover();
  const command = {
    type: "diagram.generate" as const,
    sessionId: "s",
    basis: "fix",
    nativeRange: { start, end },
    files: ["service.mjs"],
  };
  const path = join(f.workspace, "service.mjs");
  const text = "export function settle(){return credit()}";
  writeFileSync(path, text);
  const draw = () => f.service().command(command);
  const before = f.events();
  for (const bad of [
    { basis: "chat" },
    { nativeRange: { start: start + 1, end } },
    { nativeRange: { start, end: end + 1 } },
  ])
    assert.equal(
      f.service().command({ ...command, ...bad }).error?.code,
      "evidence_stale",
    );
  assert.deepEqual(f.events(), before);
  const first = draw();
  const report = f.events().at(-1)?.payload;
  assert(isImplementation(report));
  assert.deepEqual(first.diagramSnapshot, {
    id: report.id,
    basis: "fix",
    createdAt: report.createdAt,
  });
  assert.equal(report.source, "native");
  assert.equal(report.files[0].evidence, file);
  assert.equal(report.changes, 1);
  assert.deepEqual(report.tests, [
    { path: "payment.test.mjs", seq, exitCode: 0 },
  ]);
  assert(f.generate().ok);
  const latest = f.events().at(-1)?.payload;
  assert(isImplementation(latest));
  assert.equal(latest.basis, "last");
  assert.equal(latest.tests, "unknown");
  assert.equal(latest.changes, 0);
  f.recover();
  const after = f.events();
  assert.deepEqual(draw(), first);
  assert.deepEqual(f.events(), after);
  writeFileSync(path, "export function settle(){return debit()}");
  const changed = draw();
  assert(changed.ok && changed.diagramSnapshot?.id !== report.id);
  const next = f.events().at(-1)?.payload;
  assert(isImplementation(next));
  assert(next.actions.some((row) => row.to === "debit"));
  assert.deepEqual(next.tests, report.tests);
  assert.notEqual(next.files[0].digest, report.files[0].digest);
  writeFileSync(path, text);
  assert.deepEqual(draw(), first);
  assert.equal(f.events().length, after.length + 1);
});

for (const fault of [
  "duplicate-start",
  "duplicate-end",
  "api",
  "no-end",
  "workflow-collision",
] as const)
  test(`native report rejects ${fault} even for an empty file list`, (t) => {
    const f = setup(t);
    const id = "fixed";
    const start = f.append(
      "turn.started",
      {
        status: "running",
        ...(fault === "api"
          ? { source: "api" }
          : { source: "native", nativeThread: "a" }),
      },
      id,
    );
    if (fault === "duplicate-start") f.start(id);
    const end =
      fault === "no-end"
        ? start + 1
        : f.append("turn.completed", { status: "completed" }, id);
    if (fault === "duplicate-end")
      f.append("turn.completed", { status: "completed" }, id);
    if (fault === "workflow-collision")
      f.append("run.fact", {
        runId: id,
        revisionId: "rev",
        hash: "a".repeat(64),
        state: "started",
        index: 1,
      });
    const before = f.events();
    const result = f.service().command({
      type: "diagram.generate",
      basis: id,
      nativeRange: { start, end },
      files: [],
      sessionId: "s",
    });
    assert.equal(result.error?.code, "evidence_stale");
    assert.deepEqual(f.events(), before);
  });
