import assert from "node:assert/strict";
import test from "node:test";
import { record, type CoraxEvent } from "@corax/protocol";
import {
  CodexAppServer,
  type CodexNotification,
} from "../src/codex/app-server.js";
import { decodeActivity } from "../src/codex/activity.js";
import {
  f1ToolEvents,
  observeF1Tool,
} from "../../../scripts/fixtures/desktop-f1-tool.js";

function sequence(command = "sleep 2"): CodexNotification[] {
  const scope = { threadId: "native", turnId: "turn" };
  const tool = { id: "tool", type: "commandExecution", command };
  const completed = { ...tool, status: "completed", exitCode: 0 };
  return [
    {
      method: "turn/started",
      params: {
        threadId: "native",
        turn: { id: "turn", status: "inProgress" },
      },
    },
    {
      method: "item/started",
      params: { ...scope, item: { ...tool, status: "inProgress" } },
    },
    { method: "item/completed", params: { ...scope, item: completed } },
    {
      method: "turn/completed",
      params: {
        threadId: "native",
        turn: { id: "turn", status: "completed", items: [completed] },
      },
    },
  ];
}
function verify(notifications: CodexNotification[], enabled = true) {
  const codex = new CodexAppServer({ cwd: process.cwd(), env: {} });
  const stages: string[] = [];
  const observer = observeF1Tool(codex, enabled, (s) => stages.push(s));
  try {
    for (const notification of notifications)
      codex.emit("notification", notification);
    observer.verify();
    return stages;
  } finally {
    observer.close();
  }
}

function snapshot(notifications: CodexNotification[]) {
  const codex = new CodexAppServer({ cwd: process.cwd(), env: {} });
  const observer = observeF1Tool(codex, true, () => undefined);
  try {
    for (const notification of notifications)
      codex.emit("notification", notification);
    return observer.snapshot();
  } finally {
    observer.close();
  }
}

test("F1 accepts one successful read-only command with a matching native terminal", () => {
  for (const command of [
    "sleep 2",
    "/bin/zsh -lc 'sleep 2'",
    "/bin/sh -c 'sleep 2'",
  ])
    assert.deepEqual(verify(sequence(command)), ["start", "complete"]);
  assert.deepEqual(verify([], false), []);
  assert.throws(() => verify(sequence(), false));
  assert.throws(() => verify(sequence("sleep 2; touch file")));
  assert.throws(() => verify(sequence("[PATH] -lc 'sleep 2'")));
});

test("F1 accepts a terminal compaction marker without widening tool scope", () => {
  const events = sequence();
  const terminal = events.at(-1)!;
  assert(terminal.method === "turn/completed");
  const turn = terminal.params.turn;
  assert(record(turn));
  turn.items = [
    { type: "contextCompaction", id: "compact-1" },
    ...(turn.items as unknown[]),
  ];
  assert.deepEqual(verify(events), ["start", "complete"]);

  turn.items = [
    { type: "fileChange", id: "unexpected", status: "completed" },
    ...(turn.items as unknown[]).slice(1),
  ];
  assert.throws(() => verify(events));
});

test("F1 accepts Codex terminal summaries that omit the observed command item", () => {
  const events = sequence();
  const terminal = events.at(-1)!;
  assert(terminal.method === "turn/completed");
  const turn = terminal.params.turn;
  assert(record(turn));
  turn.items = [{ id: "answer", type: "agentMessage", text: "done" }];
  assert.deepEqual(verify(events), ["start", "complete"]);
});

test("F1 rejects missing, duplicate and unbound tool notifications", () => {
  const [started, running, completed, terminal] = sequence();
  for (const events of [
    [started, completed, terminal],
    [started, running, terminal],
    [started, running, completed],
    [started, running, running, completed, terminal],
    [started, running, completed, completed, terminal],
    [started, running, completed, terminal, terminal],
    [started, running, completed, terminal, running],
    [
      started,
      running,
      { ...completed, params: { ...completed.params, turnId: "other" } },
      terminal,
    ],
    [
      started,
      { ...running, params: { ...running.params, threadId: "other" } },
      completed,
      terminal,
    ],
    [
      started,
      { ...running, params: { ...running.params, itemId: "other" } },
      completed,
      terminal,
    ],
    [
      started,
      running,
      {
        ...completed,
        params: {
          ...completed.params,
          item: {
            id: "tool",
            type: "commandExecution",
            command: "sleep 2",
            status: "completed",
            exitCode: 1,
          },
        },
      },
      terminal,
    ],
    [
      started,
      running,
      completed,
      {
        ...terminal,
        params: {
          threadId: "native",
          turn: { id: "turn", status: "completed", items: [] },
        },
      },
    ],
    [
      started,
      running,
      completed,
      {
        ...terminal,
        params: {
          threadId: "native",
          turn: {
            id: "turn",
            status: "completed",
            items: [completed.params.item, completed.params.item],
          },
        },
      },
    ],
  ])
    assert.throws(() => verify(events));
});

test("F1 tool diagnostics classify invalid terminal and late command events", () => {
  const [started, running, completed, terminal] = sequence();
  assert.equal(
    snapshot([
      started,
      running,
      completed,
      {
        ...terminal,
        params: {
          threadId: "native",
          turn: { id: "turn", status: "completed", items: [] },
        },
      },
    ]).failureCode,
    "invalid_turn_items",
  );
  assert.equal(
    snapshot([started, running, completed, terminal, running]).failureCode,
    "invalid_command_event",
  );
  assert.equal(
    snapshot([started, running, completed, terminal, terminal]).failureCode,
    "invalid_turn_completed",
  );
});

function persisted(command: string): CoraxEvent[] {
  const notifications = sequence(command);
  const event = (
    type: CoraxEvent["type"],
    seq: number,
    payload: CoraxEvent["payload"],
  ): CoraxEvent => ({
    version: 1,
    eventId: `event-${seq}`,
    seq,
    type,
    sessionId: "group",
    threadId: "logical",
    turnId: "turn",
    itemId: "tool",
    occurredAt: "2026-12-28T00:00:00.000Z",
    payload,
  });
  const tools = notifications.slice(1, 3).map((n, i) => {
    const value = decodeActivity(n, "/workspace");
    assert(value && "tool" in value);
    return event("activity.updated", i + 2, { ...value.tool });
  });
  return [
    event("turn.started", 1, { nativeThread: "native" }),
    ...tools,
    event("turn.completed", 4, {}),
  ];
}

test("F1 verifies redacted persisted activities independently of raw shell identity", () => {
  for (const command of [
    "sleep 2",
    "/bin/zsh -lc 'sleep 2'",
    "/bin/sh -c 'sleep 2'",
  ]) {
    const events = persisted(command);
    assert.equal(f1ToolEvents(events, "turn", "native").seq, 3);
    for (const bad of [
      events.slice(1),
      [...events, events[2]],
      events.filter((e) => e.seq !== 3),
      events.map((e) => (e.seq === 3 ? { ...e, itemId: "other" } : e)),
      events.map((e) =>
        e.seq === 3
          ? { ...e, payload: { ...e.payload, command: "sleep 3" } }
          : e,
      ),
      events.map((e) =>
        e.seq === 3 ? { ...e, payload: { ...e.payload, exitCode: 1 } } : e,
      ),
      events.map((e) =>
        e.seq === 3 ? { ...e, payload: { ...e.payload, truncated: true } } : e,
      ),
    ])
      assert.throws(() => f1ToolEvents(bad, "turn", "native"));
    assert.throws(() => f1ToolEvents(events, "other", "native"));
    assert.throws(() => f1ToolEvents(events, "turn", "other"));
  }
});
