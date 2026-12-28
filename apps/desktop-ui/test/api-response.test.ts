import assert from "node:assert/strict";
import test from "node:test";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import { projectAgents } from "../src/features/workbench/agent-projection.js";
import type { ConversationUiState } from "../src/app/conversation-state.js";
import {
  contextAlert,
  visibleWindow,
} from "../src/features/workbench/instance-tree.js";
import {
  apiResponseFixture,
  apiResponses,
  connectionHistory,
  connectionIds,
} from "./api-response-fixture.js";
import { instanceModel } from "../src/features/workbench/instance-label.js";

test("API response receipts retain request identity and each request's usage without a native window", () => {
  const { state, events } = apiResponseFixture();
  const item = state.instances![0]!;
  assert.equal(item.model, "requested-alias");
  assert.equal(item.connectionId, connectionIds[0]);
  assert.equal(item.thread, undefined);
  assert.equal(item.usage, undefined);
  assert.deepEqual(item.apiReceipt?.responses, apiResponses);
  assert.equal(visibleWindow(item, true), undefined);
  assert.equal(contextAlert(item, true, 1), false);
  const replayed = events.reduce<ConversationUiState>(
    (s, event) =>
      conversationReducer(s, { type: "runner_event", live: false, event }),
    {
      ...initialConversationState,
      sessionId: "api-session",
      threadId: "logical-api",
    },
  );
  assert.deepEqual(replayed.instances, state.instances);
  assert.deepEqual(
    conversationReducer(state, { type: "runner_event", event: events.at(-1)! })
      .instances,
    state.instances,
  );
});

test("API connection identity comes from the first start, including failed and unreported turns on replay", () => {
  const f = connectionHistory();
  f.emit("turn.started", f.events[1].payload, "later");
  const rows = f.current().instances!;
  assert.deepEqual(
    rows.map((x) => [x.connectionId, x.state, x.apiReceipt]),
    [
      [connectionIds[0], "failed", undefined],
      [undefined, "completed", undefined],
      [connectionIds[1], "running", undefined],
    ],
  );
  assert.deepEqual(
    rows.map((x) => instanceModel(x, rows)),
    [
      `API [${connectionIds[0]}] · requested-alias`,
      "Codex · requested-alias",
      `API [${connectionIds[1]}] · requested-alias`,
    ],
  );
  const replay = f.events.reduce<ConversationUiState>(
    (s, event) =>
      conversationReducer(s, { type: "runner_event", live: false, event }),
    {
      ...initialConversationState,
      sessionId: "api-session",
      threadId: "logical-api",
    },
  );
  assert.deepEqual(replay.instances, rows);
});

test("legacy, malformed or contradictory API requests have no verified connection", () => {
  const { state, events } = apiResponseFixture([]);
  const event = events[1];
  for (const patch of [
    { main: undefined },
    { main: "codex" },
    { main: "remote:invalid:requested-alias" },
    { model: "different" },
    { model: undefined },
    { nativeThread: "unexpected" },
  ]) {
    const [row] = projectAgents(
      { ...state, instances: [] },
      { ...event, payload: { ...event.payload, ...patch } },
    )!;
    assert(row.api);
    assert.equal(row.thread, undefined);
    assert.equal(row.connectionId, undefined);
  }
});

test("API observations cannot update native, unstarted, completed or already recorded instances", () => {
  const f = apiResponseFixture();
  const event = f.events.at(-1)!;
  const rows = f.state.instances!;
  const changed = {
    ...event,
    payload: {
      version: 1,
      kind: "api",
      responses: [{ model: "wrong-snapshot", usage: null }],
    },
  };
  assert.deepEqual(projectAgents(f.state, changed), rows);
  for (const overrides of [
    { api: false },
    { end: event.occurredAt },
    { role: "child" as const },
  ]) {
    const instances = [{ ...rows[0]!, apiReceipt: undefined, ...overrides }];
    assert.deepEqual(
      projectAgents({ ...f.state, instances }, event),
      instances,
    );
  }
  assert.deepEqual(projectAgents({ ...f.state, instances: [] }, event), []);
  f.emit("turn.completed", { status: "completed" }, "api-turn");
  assert.deepEqual(
    f.current().instances![0]!.apiReceipt?.responses,
    apiResponses,
  );
  assert.equal(f.current().instances![0]!.state, "completed");
});

const first = {
  model: "requested-alias",
  usage: { input: 4, output: 1, total: 5 },
};
const second = { model: "requested-alias", usage: null };
const observation = { version: 1, kind: "api", responses: [first, second] };

test("a partial receipt survives termination and replays without inventing a second response", () => {
  for (const terminal of ["turn.failed", "turn.interrupted"] as const) {
    const f = apiResponseFixture([], first);
    const row = f.state.instances![0];
    assert.deepEqual(row.handoffTool, { verifiedAt: 3, firstResponse: first });
    assert.equal(row.sampled, f.events[2].occurredAt);
    assert.equal(row.apiReceipt, undefined);
    f.emit(terminal, { status: terminal.slice(5) }, "api-turn");
    f.emit("agent.observed", observation, "api-turn");
    const ended = f.current().instances![0];
    assert.equal(ended.apiReceipt, undefined);
    assert.deepEqual(ended.handoffTool, row.handoffTool);
    assert.equal(ended.state, terminal.slice(5));
    const replay = f.events.reduce<ConversationUiState>(
      (s, event) =>
        conversationReducer(s, { type: "runner_event", event, live: false }),
      initialConversationState,
    );
    assert.deepEqual(replay.instances, f.current().instances);
  }
});

test("only a matching pair can complete the active handoff; invalid packets cannot replace the recorded usage", () => {
  const f = apiResponseFixture([], first);
  const tool = f.events[2];
  const before = f.events
    .slice(0, 2)
    .reduce<ConversationUiState>(
      (s, event) => conversationReducer(s, { type: "runner_event", event }),
      initialConversationState,
    );
  const wrong = { ...first, model: "other" };
  const altered = { ...first, usage: { input: 1, output: 4, total: 5 } };
  const full = {
    ...tool,
    type: "agent.observed" as const,
    itemId: undefined,
    seq: 4,
    eventId: "full",
    payload: observation,
  };
  for (const event of [
    full,
    { ...tool, payload: { ...tool.payload, firstResponse: wrong } },
    { ...tool, threadId: "other" },
    { ...tool, sessionId: "other" },
  ])
    assert.deepEqual(projectAgents(before, event), before.instances);
  for (const event of [
    { ...tool, seq: 4, payload: { ...tool.payload, firstResponse: altered } },
    { ...full, seq: 3 },
    { ...full, threadId: "other" },
    { ...full, sessionId: "other" },
    { ...full, turnId: "other" },
    ...[
      [first],
      [altered, second],
      [wrong, second],
      [first, wrong],
      [second, first],
    ].map((responses) => ({ ...full, payload: { ...observation, responses } })),
  ])
    assert.deepEqual(projectAgents(f.state, event), f.state.instances);
  f.emit("agent.observed", observation, "api-turn");
  f.emit(
    "agent.observed",
    { ...observation, responses: [first, altered] },
    "api-turn",
  );
  assert.deepEqual(f.current().instances![0].apiReceipt, observation);
});
