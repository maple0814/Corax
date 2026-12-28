import assert from "node:assert/strict";
import test from "node:test";
import { remoteRef, type CoraxEvent } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import { historySummary } from "../src/app/history-summary.js";
import { instanceModel } from "../src/features/workbench/instance-label.js";
import { nativeFlow } from "../src/features/workbench/native-flow.js";
import {
  apiResponseFixture,
  connectionHistory,
  connectionIds,
} from "./api-response-fixture.js";

const restart = { status: "interrupted", reason: "runner_restart" };

test("recent runs preserve same-name request identities on failure and recovery, never service responses or later choices", () => {
  const f = connectionHistory();
  f.emit("turn.started", f.events[1].payload, "later");
  f.emit("session.status", restart);
  const before = f.current();
  assert.deepEqual(
    before.runs.map((r) => [r.status, r.recovered, r.recipient]),
    [
      [
        "interrupted",
        true,
        {
          firstSeq: 6,
          source: "api",
          model: "requested-alias",
          connectionId: connectionIds[1],
        },
      ],
      [
        "completed",
        false,
        { firstSeq: 4, source: "native", model: "requested-alias" },
      ],
      [
        "failed",
        false,
        {
          firstSeq: 2,
          source: "api",
          model: "requested-alias",
          connectionId: connectionIds[0],
        },
      ],
    ],
  );
  f.emit("turn.completed", { status: "completed", main: "codex" }, "later");
  assert.deepEqual(f.current().runs, before.runs);
  const replay = (
    events: CoraxEvent[],
    state: ConversationUiState,
    live: boolean,
  ) =>
    events.reduce(
      (s, event) =>
        conversationReducer(s, { type: "runner_event", event, live }),
      state,
    );
  const page = replay(f.events.slice(0, 6), initialConversationState, false);
  const resumed = replay(
    f.events.slice(6),
    { ...page, lastNativeSelection: { id: "other" } },
    true,
  );
  assert.deepEqual(resumed.runs, before.runs);
  assert.doesNotMatch(
    historySummary(resumed),
    /11111111|requested-alias|firstSeq|other|recipient/,
  );
  const reply = apiResponseFixture();
  reply.emit("turn.completed", { status: "completed" }, "api-turn");
  assert.deepEqual(reply.current().runs[0].recipient, before.runs[2].recipient);
});

test("recent runs distinguish a recorded native selection, compaction, incomplete starts and contradictory connections", () => {
  const f = apiResponseFixture([]);
  f.emit("turn.completed", { status: "completed" }, "api-turn");
  const native = {
    source: "native",
    status: "running",
    main: "codex",
    nativeThread: "carrier",
    model: "catalogue-default",
  };
  f.emit(
    "turn.started",
    {
      ...native,
      nativeSelection: { id: "picked", effort: "high" },
      handoff: "1".repeat(64),
    },
    "native",
  );
  const active = f.current();
  assert.equal(instanceModel(active.instances!.at(-1)!), "Codex · picked");
  f.emit("session.status", restart);
  for (const snapshot of [
    f.current(),
    f.events.reduce(
      (state, event) =>
        conversationReducer(state, { type: "runner_event", event }),
      initialConversationState,
    ),
  ]) {
    const { main } = nativeFlow(snapshot, false).runs[0];
    assert.equal(main.firstSeq, snapshot.runs[0].recipient?.firstSeq);
    assert.equal(instanceModel(main), "Codex · picked");
    assert.equal(snapshot.lastNativeSelection, undefined);
  }
  f.emit(
    "turn.started",
    { ...native, messageId: "m-compact", nativeMode: "compact" },
    "compact",
  );
  f.emit("turn.completed", { status: "completed" }, "compact");
  f.emit("turn.starting", { status: "starting" });
  f.emit("session.status", restart);
  f.emit(
    "turn.started",
    {
      status: "running",
      source: "api",
      model: "one",
      main: remoteRef(connectionIds[1], "two"),
    },
    "bad",
  );
  f.emit("turn.failed", { status: "failed" }, "bad");
  f.emit(
    "turn.started",
    { ...native, main: remoteRef(connectionIds[1], "one") },
    "wrong-native",
  );
  f.emit("turn.completed", { status: "completed" }, "wrong-native");
  assert.deepEqual(
    f
      .current()
      .runs.slice(0, 5)
      .map((r) => r.recipient),
    [
      undefined,
      undefined,
      undefined,
      { firstSeq: 6, source: "compact" },
      { firstSeq: 4, source: "native", model: "picked", effort: "high" },
    ],
  );
});

test("recent request snapshots remain bounded when the sidebar drops old instances", () => {
  const f = connectionHistory();
  f.emit("turn.completed", { status: "completed" }, "later");
  let state: ConversationUiState = { ...f.current(), instances: undefined };
  for (let i = 1; i <= 32; i++) {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        ...f.events.at(-1)!,
        seq,
        eventId: `empty-${i}`,
        turnId: `legacy-${i}`,
      },
    });
    assert.equal(state.runs[0].recipient, undefined);
    assert.deepEqual(
      state.runs.flatMap((run) =>
        run.recipient ? [run.recipient.firstSeq] : [],
      ),
      [6, 4, 2].slice(0, 32 - i),
    );
  }
  assert.equal(state.runs.length, 32);
});

test("a pending local start preserves its audit but is not exported as an interrupted run", () => {
  for (const explicit of [false, true]) {
    const f = connectionHistory();
    f.emit("session.status", restart);
    const prior = f.current();
    const id = "pending-message";
    f.emit("message.created", {
      role: "user",
      text: "unconfirmed text",
      messageId: id,
    });
    f.emit("turn.starting", f.events[0].payload);
    if (explicit)
      f.emit("session.status", {
        status: "start_unknown",
        reason: "turn_start_uncertain",
        messageId: id,
      });
    const restore = (late: boolean) => {
      const rows = [...f.events];
      let current: ConversationUiState = {
        ...initialConversationState,
        continuation: "local",
        sessionId: prior.sessionId,
        threadId: prior.threadId,
      };
      if (late)
        rows.push({
          ...f.events[3],
          seq: rows.length + 1,
          eventId: "late-start",
          turnId: "late",
          payload: { ...f.events[3].payload, messageId: id },
        });
      rows.push({
        ...f.events[6],
        seq: rows.length + 1,
        eventId: "new-restart",
      });
      for (const event of rows)
        current = conversationReducer(current, { type: "runner_event", event });
      return current;
    };
    const pending = restore(false);
    const summary = JSON.parse(historySummary(pending));
    assert.deepEqual(
      summary.recentRuns,
      JSON.parse(historySummary(prior)).recentRuns,
    );
    assert.equal(summary.messages.user, 1);
    assert.doesNotMatch(
      historySummary(pending),
      /unconfirmed text|pending-message|requested-alias/,
    );
    assert.equal(pending.messages.at(-1)?.delivery, "unknown");
    assert.equal(pending.runs[0].status, "unconfirmed");
    assert.equal(pending.runs[0].recipient, undefined);
    assert.equal(pending.runs[0].context?.bytes, 400);
    assert.deepEqual(pending.runs.slice(1), prior.runs);
    const late = restore(true);
    assert.equal(late.messages.at(-1)?.delivery, undefined);
    assert.equal(late.runs[0].status, "interrupted");
    assert.equal(late.runs[0].recipient?.source, "native");
    assert.equal(
      JSON.parse(historySummary(late)).recentRuns.length,
      prior.runs.length + 1,
    );
  }
});
