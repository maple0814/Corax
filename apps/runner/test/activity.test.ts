import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import {
  isCoraxCommandResultEnvelope,
  isCoraxEvent,
  type ActivityItem,
  type CoraxEvent,
} from "@corax/protocol";
import { TurnActivity } from "../src/domain/activity/turn-activity.js";
import { decodeActivity } from "../src/codex/activity.js";
import { NativeTestEvidence } from "../src/server/native-test-evidence.js";
import { openFixture, sendCommand } from "./fixtures/runner-server.js";

const command = {
  kind: "command",
  command: "printf ok",
  status: "running",
  exitCode: null,
  truncated: false,
} as const;

test("only exact native shell invocations produce Node test receipts before redaction", () => {
  const receipts = new NativeTestEvidence();
  const invoke = (raw: string, seq: number) => {
    const activity = decodeActivity(
      {
        method: "item/completed",
        params: {
          item: {
            type: "commandExecution",
            id: `test-${seq}`,
            command: raw,
            status: "completed",
            exitCode: 0,
          },
        },
      },
      "/workspace",
    );
    assert(activity && "tool" in activity && activity.tool.kind === "command");
    assert(!activity.tool.command.includes("/bin/"));
    receipts.observe(activity.itemId, seq, activity.tool);
    return activity;
  };
  const inner = "node --test payment.test.mjs";
  const wrapped = invoke(`/bin/zsh -lc '${inner}'`, 1);
  const bare = invoke(inner, 2);
  assert.notEqual(wrapped.commandKey, bare.commandKey);
  invoke(`/bin/sh -c '${inner}'`, 3);
  invoke(`/bin/bash -lc '${inner}'`, 4);
  for (const [i, raw] of [
    `[PATH] -lc '${inner}'`,
    `/other/bin/sh -c '${inner}'`,
    `/bin/zsh -lc '${inner} && true'`,
    `/bin/zsh -lc '${inner}' > file`,
    `/bin/zsh -lc '${inner}\n'`,
    `/bin/zsh -lc 'node --test ../payment.test.mjs'`,
    `/bin/sh -c 'echo ${inner}'`,
    `/bin/sh -c '${inner}' additional`,
    `no\u001b[0mde --test payment.test.mjs`,
    `${inner}\r`,
    `/bin/sh -c '${inner}\r'`,
  ].entries())
    invoke(raw, i + 5);
  assert.deepEqual(
    receipts.receipts.map((r) => r.seq),
    [1, 2, 3, 4],
  );
  assert.equal(receipts.incomplete, true);
});

test("MCP activities upgrade the same item only from exact completed Computer Use metadata", () => {
  const start = decodeActivity(
    {
      method: "item/started",
      params: {
        item: {
          type: "mcpToolCall",
          id: "mcp-1",
          server: "computer",
          tool: "click",
          status: "inProgress",
          arguments: { token: "do-not-forward" },
        },
      },
    },
    "/workspace",
  );
  const complete = decodeActivity(
    {
      method: "item/completed",
      params: {
        item: {
          type: "mcpToolCall",
          id: "mcp-1",
          server: "computer",
          tool: "click",
          status: "completed",
          arguments: { screenshot: "secret://screenshot" },
          appContext: {
            appName: "  Editor  ",
            resourceUri: "secret://resource",
          },
          result: {
            content: [{ text: "private response" }],
            _meta: { "codex/toolSurface": { kind: "computerUse" } },
          },
        },
      },
    },
    "/workspace",
  );
  assert(start && "tool" in start && start.tool.kind === "mcp_tool");
  assert(
    complete &&
      "tool" in complete &&
      complete.tool.kind === "computer_use" &&
      complete.tool.appName === "Editor",
  );
  const items: ActivityItem[] = [];
  const turn = new TurnActivity((id, item) => {
    assert.equal(id, "mcp-1");
    items.push(item);
  });
  turn.accept(start);
  turn.accept(complete);
  turn.accept(complete);
  assert.deepEqual(items, [start.tool, complete.tool]);
  assert.doesNotMatch(JSON.stringify(items), /secret|private|click|screenshot/);
});

test("Computer Use labeling fails closed for similar names, app context and malformed metadata", () => {
  const decode = (overrides: Record<string, unknown>) =>
    decodeActivity(
      {
        method: "item/completed",
        params: {
          item: {
            type: "mcpToolCall",
            id: "mcp-2",
            server: "computer-use",
            tool: "computer_use",
            status: "completed",
            appContext: { appName: "Normal app" },
            ...overrides,
          },
        },
      },
      "/workspace",
    );
  const generic = [
    decode({}),
    decode({
      result: { _meta: { "codex/toolSurface": { kind: "computer" } } },
    }),
    decode({ result: { _meta: { "codex/toolSurface": "computerUse" } } }),
  ];
  assert.ok(
    generic.every(
      (activity) =>
        activity && "tool" in activity && activity.tool.kind === "mcp_tool",
    ),
  );
  const unsafeName = decode({
    result: { _meta: { "codex/toolSurface": { kind: "computerUse" } } },
    appContext: { appName: "Bad\nName" },
  });
  assert(
    unsafeName &&
      "tool" in unsafeName &&
      unsafeName.tool.kind === "computer_use" &&
      unsafeName.tool.appName === null,
  );
});

test("tool activities bind before broadcast, redact split secrets and replay only the filtered projection", async () => {
  const fixture = await openFixture();
  try {
    const { sessionId, threadId } = await sendCommand(fixture, "create", {
      type: "session.create",
    });
    assert.ok(sessionId && threadId);
    const { turnId } = await sendCommand(fixture, "turn", {
      type: "turn.send",
      sessionId,
      text: "hello",
    });
    assert.ok(turnId);
    const live: CoraxEvent[] = [];
    fixture.socket.on("message", (bytes) => {
      const frame = JSON.parse(bytes.toString());
      if (frame.kind === "event") live.push(frame.event);
    });
    const notice = (method: string, data: Record<string, unknown>) =>
      fixture.codex.emitNotification(method, { threadId, turnId, ...data });
    const output = (itemId: string, delta: string, extra = {}) =>
      notice("item/commandExecution/outputDelta", { itemId, delta, ...extra });
    const start = {
      type: "commandExecution",
      id: "a",
      command: "run --token hidden-argument",
      status: "inProgress",
    };
    output("a", "unbound");
    notice("item/started", { item: start });
    notice("turn/completed", { turn: { id: "different", status: "failed" } });
    notice("item/started", { item: { ...start, id: "b" } });
    output("a", "wrong-turn", { turnId: "different" });
    output("a", "wrong-thread", { threadId: "other" });
    output("a", "missing-turn", { turnId: undefined });
    output("a", "ready\nAuthoriz");
    output("b", "other item\n");
    output("a", "ation: Bearer hidden-output\n/Users/test/private\n");
    const end = {
      ...start,
      status: "failed",
      exitCode: 17,
      aggregatedOutput: "duplicate",
    };
    notice("item/completed", {
      item: { ...end, command: "run --token other-argument", exitCode: 23 },
    });
    notice("item/completed", { item: end });
    notice("item/completed", { item: end });
    output("a", "late");
    notice("item/completed", {
      item: { ...end, id: "b", exitCode: "invalid" },
    });
    notice("item/completed", {
      item: {
        ...end,
        id: "c",
        status: "completed",
        exitCode: 0,
        aggregatedOutput: "fallback",
      },
    });
    const changes = [
      join(fixture.workspace, "src", "应用.ts"),
      join(fixture.workspace, "..", "private"),
    ].map((path) => ({ path, kind: { type: "update" }, diff: "hidden-patch" }));
    notice("item/completed", {
      item: { type: "fileChange", id: "files", status: "declined", changes },
    });
    notice("item/fileChange/outputDelta", {
      itemId: "files",
      delta: "hidden-patch",
    });
    notice("turn/completed", { turn: { id: turnId, status: "completed" } });
    output("b", "late");
    const replay = await sendCommand(fixture, "replay", {
      type: "session.replay",
      sessionId,
      lastSeq: 0,
    });
    assert.ok(isCoraxCommandResultEnvelope(replay) && replay.events);
    const events = replay.events.filter((e) => e.type === "activity.updated");
    assert.deepEqual(
      events,
      live.filter((e) => e.type === "activity.updated"),
    );
    assert.ok(
      events.every(
        (e) =>
          e.sessionId === sessionId &&
          e.threadId === threadId &&
          e.turnId === turnId,
      ),
    );
    assert.doesNotMatch(
      JSON.stringify(live),
      /unbound|wrong-|missing-turn|hidden-|private|Users|duplicate|late/,
    );
    assert.equal(
      live.some((e) => e.type === "codex.notification"),
      false,
    );
    const byItem = (id: string) =>
      events.filter((e) => e.itemId === id).map((e) => e.payload);
    assert.deepEqual(
      byItem("a").map((p) => p.status ?? p.kind),
      ["running", "output", "failed", "output"],
    );
    assert.equal(byItem("a")[2]?.exitCode, 17);
    assert.match(
      byItem("a")
        .map((p) => p.delta)
        .join(""),
      /^ready\n\[REDACTED\]\n\[PATH\]/,
    );
    assert.deepEqual(
      byItem("b").map((p) => p.delta),
      [undefined, "other item\n"],
    );
    assert.equal(byItem("c")[1]?.delta, "fallback");
    assert.deepEqual(byItem("files"), [
      {
        kind: "file",
        status: "declined",
        truncated: false,
        changes: [
          { path: "src/应用.ts", operation: "update" },
          { path: null, operation: "update" },
        ],
      },
    ]);
    assert.equal(live.at(-1)?.type, "turn.completed");
    assert.ok(!live.some((e) => e.type === "turn.failed"));
  } finally {
    await fixture.close();
  }
});

test("a longer completion aggregate flags a missing suffix without duplicating streamed output", () => {
  const items: ActivityItem[] = [];
  const activity = new TurnActivity((_, item) => items.push(item));
  const itemId = "a";
  activity.accept({ itemId, tool: command });
  activity.accept({ itemId, delta: "first\n" });
  activity.accept({
    itemId,
    tool: { ...command, status: "completed", exitCode: 0 },
    aggregate: "first\nlast\n",
  });
  const output = items.filter((e) => e.kind === "output");
  assert.equal(output.map((e) => e.delta).join(""), "first\n");
  assert.equal(output.at(-1)?.truncated, true);
});

test("byte, item and frame limits bound output while retaining completion evidence", () => {
  const items: ActivityItem[] = [];
  const activity = new TurnActivity((_, item) => items.push(item));
  for (let i = 0; i < 40; i++) {
    const itemId = String(i);
    activity.accept({ itemId, tool: command });
    if (!i)
      for (let j = 0; j < 100; j++) activity.accept({ itemId, delta: "ok\n" });
    activity.accept({ itemId, delta: "好".repeat(10000) });
    activity.accept({
      itemId,
      tool: { ...command, status: "completed", exitCode: 0 },
    });
  }
  activity.finish();
  const output = items.filter((item) => item.kind === "output");
  assert.ok(
    output.every(
      (item) =>
        !item.delta.includes("�") && Buffer.byteLength(item.delta) <= 8192,
    ),
  );
  assert.equal(output.filter((item) => item.truncated).length, 32);
  assert.ok(output.length <= 63);
  assert.ok(
    Buffer.byteLength(output.map((item) => item.delta).join("")) <= 32768,
  );
  assert.equal(
    items.filter((item) => item.kind === "command" && item.exitCode === 0)
      .length,
    32,
  );
  assert.equal(items.filter((item) => item.kind === "diagnostic").length, 1);
});

test("activity decoder rejects missing routing, unsafe paths, malformed outcomes and raw fields without breaking old events", () => {
  const event = {
    version: 1,
    eventId: "event",
    seq: 1,
    type: "activity.updated",
    sessionId: "s",
    threadId: "t",
    turnId: "r",
    itemId: "i",
    occurredAt: new Date().toISOString(),
    payload: command,
  };
  assert.ok(isCoraxEvent(event));
  for (const field of ["threadId", "turnId", "itemId"])
    assert.ok(!isCoraxEvent({ ...event, [field]: undefined }));
  for (const payload of [
    { ...command, exitCode: 0 },
    { ...command, raw: "private" },
    { ...command, status: "unknown" },
    { kind: "output", delta: "好".repeat(3000), truncated: false },
    {
      kind: "file",
      changes: [{ operation: "add", path: "../outside" }],
      truncated: false,
      status: "completed",
    },
  ])
    assert.ok(!isCoraxEvent({ ...event, payload }));
  assert.ok(
    isCoraxEvent({
      ...event,
      type: "item.completed",
      payload: { method: "item/completed" },
    }),
  );
});
