import assert from "node:assert/strict";
import test from "node:test";
import {
  linkSync,
  mkdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import WebSocket from "ws";
import {
  isCoraxCommand,
  isCoraxCommandResultEnvelope,
  isCoraxEvent,
  isImplementation,
  type SourceDiffRequest,
} from "@corax/protocol";
import { sourceDiff } from "../src/orchestration/source-diff.js";
import type { CodexAppServerPort } from "../src/codex/app-server.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import {
  openFixture,
  sendCommand,
  waitForMessage,
  startFixture,
} from "./fixtures/runner-server.js";

const request: SourceDiffRequest = {
  type: "diagram.diff",
  id: "current",
  previous: "old",
  node: 0,
  sessionId: "s",
};

test("adjacent source patches preserve repeat occurrences, line endings and both coordinate systems", () => {
  const diff = sourceDiff(
    request,
    "one\ntwo\none\nend",
    "one\none\nthree\nend\r\n",
  );
  assert.deepEqual(diff.changes, [
    { kind: "remove", line: 2, text: "two", ending: "\n" },
    { kind: "remove", line: 4, text: "end", ending: "" },
    { kind: "add", line: 3, text: "three", ending: "\n" },
    { kind: "add", line: 4, text: "end", ending: "\r\n" },
  ]);
  assert.deepEqual(sourceDiff(request, "x\u2028", "x\u2028").changes, []);
  assert.deepEqual(sourceDiff(request, "", "\n").changes, [
    { kind: "add", line: 1, text: "", ending: "\n" },
  ]);
  const result = {
    version: 1,
    kind: "result",
    ok: true,
    requestId: "req",
    sessionId: "s",
    sourceDiff: diff,
  };
  assert.ok(isCoraxCommand(request));
  assert.ok(isCoraxCommandResultEnvelope(result));
  for (const fields of [
    { previous: "current" },
    { node: 180 },
    { node: -1 },
    { file: "other.js" },
    { text: "changed" },
  ])
    assert(!isCoraxCommand({ ...request, ...fields }));
  for (const changes of [
    [],
    [diff.changes[0], diff.changes[0]],
    [{ ...diff.changes[0], line: 0 }],
    [{ ...diff.changes[0], ending: "other" }],
    [{ ...diff.changes[0], text: "two\nmore" }],
  ])
    assert(
      !isCoraxCommandResultEnvelope({
        ...result,
        sourceDiff: { ...diff, changes },
      }),
    );
  assert(!isCoraxCommandResultEnvelope({ ...result, sourceLine: "mixed" }));
});

test("comparison rejects oversize inputs and patches as a whole, including UTF-8 byte overflow", () => {
  const boundary = "字".repeat(170) + "a\n";
  assert.equal(sourceDiff(request, "", boundary.repeat(32)).changes.length, 32);
  assert.equal(sourceDiff(request, "", "x\n".repeat(128)).changes.length, 128);
  assert.equal(
    sourceDiff(request, "a\n".repeat(1024), "a\n".repeat(1023)).changes[0].line,
    1024,
  );
  for (const text of [
    "a\n".repeat(1025),
    "a\n".repeat(129),
    "x".repeat(513),
    boundary.repeat(32) + "x",
  ])
    assert.throws(() => sourceDiff(request, "", text), /diff_limit/);
});

test("closing one of two same-root sessions invalidates its diffs and live reads across sockets", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  const port: CodexAppServerPort = f.codex;
  port.threadModel = (id) => (id === "thread-1" ? "model-a" : "model-b");
  const file = join(f.workspace, "amount.js");
  const save = async (sessionId: string, value: number) => {
    writeFileSync(file, `function price() {\n  return ${value};\n}\n`);
    const result = await sendCommand(f, `${sessionId}-${value}`, {
      type: "diagram.generate",
      sessionId,
      files: ["amount.js"],
      basis: "latest",
    });
    assert(result.ok, result.error?.code);
    const report = store
      .listEvents(sessionId, 0)
      .events.map((e) => e.payload)
      .filter(isImplementation)
      .at(-1);
    assert(report);
    return report.id;
  };
  const pair = async (label: string, from: number) => {
    const { sessionId, threadId } = await sendCommand(f, label, {
      type: "session.create",
    });
    assert(sessionId && threadId);
    const { turnId } = await sendCommand(f, `${label}-send`, {
      type: "turn.send",
      sessionId,
      text: "check",
    });
    assert(turnId);
    const done = waitForMessage(
      f.socket,
      (m) =>
        isCoraxEvent(m.event) &&
        m.event.type === "turn.completed" &&
        m.event.turnId === turnId,
    );
    f.codex.emitNotification("turn/completed", {
      threadId,
      turn: { id: turnId, status: "completed" },
    });
    await done;
    const previous = await save(sessionId, from);
    const id = await save(sessionId, 99);
    return { ...request, sessionId, previous, id, node: 1 };
  };
  const a = await pair("a", 31),
    b = await pair("b", 42);
  const compare = async (cmd: SourceDiffRequest, from: number) => {
    const result = await sendCommand(f, cmd.sessionId, cmd);
    assert(isCoraxCommandResultEnvelope(result));
    assert.deepEqual(
      result.sourceDiff?.changes.map((c) => c.text),
      [`  return ${from};`, "  return 99;"],
    );
  };
  await compare(a, 31);
  await compare(b, 42);
  const line = {
    type: "diagram.source",
    sessionId: a.sessionId,
    id: a.id,
    node: a.node,
  } as const;
  const status = { type: "session.status", sessionId: a.sessionId } as const;
  const live = await sendCommand(f, "status", status);
  assert(
    isCoraxCommandResultEnvelope(live) &&
      live.nativeSelection?.id === "model-a",
  );
  const original = await sendCommand(f, "line", line);
  assert(
    isCoraxCommandResultEnvelope(original) &&
      original.sourceLine?.includes("99"),
  );
  const previous = f.socket;
  const socket = new WebSocket(
    `ws://${f.host}:${f.port}/ws`,
    ["corax.v1", `corax.auth.${f.token}`],
    { headers: { origin: "http://127.0.0.1:4173" } },
  );
  t.after(() => socket.close());
  await waitForMessage(socket, (m) => m.kind === "ready");
  f.socket = socket;
  previous.close();
  await compare(a, 31);
  assert(
    (
      await sendCommand(f, "close", {
        type: "session.close",
        sessionId: a.sessionId,
      })
    ).ok,
  );
  const closed = await sendCommand(f, a.sessionId, a);
  assert.equal(closed.error?.code, "diff_unavailable");
  assert(!("sourceDiff" in closed));
  const ended = await sendCommand(f, "status", status);
  assert.equal(ended.error?.code, "session_not_found");
  assert(!("nativeSelection" in ended));
  await compare(b, 42);
  const before = await save(a.sessionId, 51);
  const stale = await sendCommand(f, "line", line);
  assert.equal(stale.error?.code, "evidence_stale");
  assert(!("sourceLine" in stale));
  const after = await save(a.sessionId, 52);
  assert.notEqual(before, after);
  assert.equal(
    (
      await sendCommand(f, "offline-diff", {
        ...a,
        previous: before,
        id: after,
      })
    ).error?.code,
    "diff_unavailable",
  );
  assert.equal(f.codex.turnStarts, 2);
});

test("bridge checks adjacent versions and workspace before revealing changes, even for replayed request ids", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture(
    (s) => {
      store = s;
    },
    undefined,
    "external",
  );
  t.after(() => f.close());
  const { sessionId, threadId } = await sendCommand(f, "create", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "turn", {
    type: "turn.send",
    text: "review",
    sessionId,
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
  const path = join(f.workspace, "price.js");
  const body = (x: number) => `function total() {\n  return ${x};\n}\n`;
  const versions = () =>
    store
      .listEvents(sessionId, 0)
      .events.map((e) => e.payload)
      .filter(isImplementation);
  const save = async (x: number) => {
    writeFileSync(path, body(x));
    const reply = await sendCommand(f, `save-${x}`, {
      type: "diagram.generate",
      basis: "latest",
      sessionId,
      files: ["price.js"],
    });
    assert(reply.ok);
    return versions().at(-1)!;
  };
  const a = await save(491),
    b = await save(492);
  assert.deepEqual(a.actions, b.actions);
  const command = { ...request, sessionId, previous: a.id, id: b.id, node: 1 };
  const seq = store.latestSequence();
  const reply = await sendCommand(f, "rows", command);
  assert(isCoraxCommandResultEnvelope(reply));
  assert.deepEqual(reply.sourceDiff?.changes, [
    { kind: "remove", line: 2, text: "  return 491;", ending: "\n" },
    { kind: "add", line: 2, text: "  return 492;", ending: "\n" },
  ]);
  assert.equal(store.latestSequence(), seq);
  assert(
    !JSON.stringify(store.listEvents(sessionId, 0)).includes("return 491;"),
  );
  assert.equal(
    (await sendCommand(f, "rows", { ...command, node: 0 })).error?.code,
    "request_id_conflict",
  );
  const other = await sendCommand(f, "other", { type: "session.create" });
  assert(other.sessionId);
  assert(
    !(
      await sendCommand(f, "foreign", {
        ...command,
        sessionId: other.sessionId,
      })
    ).ok,
  );
  const stale = async () => {
    const result = await sendCommand(f, "rows", command);
    assert.equal(result.error?.code, "evidence_stale");
    assert(!("sourceDiff" in result));
  };
  const link = join(f.workspace, "link.js");
  linkSync(path, link);
  await stale();
  unlinkSync(link);
  renameSync(f.workspace, f.workspace + "-original");
  mkdirSync(f.workspace);
  writeFileSync(path, body(492));
  await stale();
  renameSync(f.workspace, f.workspace + "-replacement");
  renameSync(f.workspace + "-original", f.workspace);
  const c = await save(493);
  await stale();
  assert.equal(
    (await sendCommand(f, "skip", { ...command, id: c.id })).error?.code,
    "diff_unavailable",
  );
  const d = await save(494),
    e = await save(495);
  writeFileSync(path, body(492));
  assert.equal(
    (await sendCommand(f, "rows", command)).error?.code,
    "diff_unavailable",
  );
  writeFileSync(path, body(495));
  const latest = { ...command, id: e.id, previous: d.id };
  assert((await sendCommand(f, "recent", latest)).ok);
  assert.equal(f.codex.turnStarts, 1);
  f.socket.close();
  await f.stopRunner();
  const reopened = await startFixture(
    f.projectRoot,
    f.workspace,
    "dev-diff-cold",
    (s) => {
      store = s;
    },
    undefined,
    undefined,
    "external",
  );
  try {
    assert.equal(versions().length, 5);
    assert.equal(
      (await sendCommand(reopened, "cold", latest)).error?.code,
      "diff_unavailable",
    );
    assert.equal(reopened.codex.turnStarts, 0);
  } finally {
    await reopened.close();
  }
});
