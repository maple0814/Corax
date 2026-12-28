import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import {
  isCoraxEvent,
  type CoraxCommandResultEnvelope,
  type CoraxEvent,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import { visibleWindow } from "../src/features/workbench/instance-tree.js";
import { SessionStream } from "../src/runner/session-stream.js";

function event(seq: number, previousSessionSeq?: number): CoraxEvent {
  return {
    version: 1,
    eventId: `e${seq}`,
    seq,
    previousSessionSeq,
    sessionId: "s",
    threadId: "t",
    type: "session.status",
    occurredAt: new Date(0).toISOString(),
    payload: { status: "idle" },
  };
}
function page(
  events: CoraxEvent[],
  replayComplete = true,
  nextSeq = events.at(-1)?.seq ?? 0,
): CoraxCommandResultEnvelope {
  return {
    kind: "result",
    requestId: "r",
    version: 1,
    ok: true,
    sessionId: "s",
    events,
    replayComplete,
    nextSeq,
  };
}
function setup(cursor = 0) {
  const delivered: [number, boolean][] = [];
  const direct: number[] = [];
  const replay: boolean[] = [];
  const reads: {
    cursor: number;
    resolve: (result: CoraxCommandResultEnvelope) => void;
  }[] = [];
  let failures = 0;
  const stream = new SessionStream(
    "s",
    "t",
    cursor,
    (id, cursor) =>
      new Promise((resolve) => {
        assert.equal(id, "s");
        reads.push({ cursor, resolve });
      }),
    (event, history, immediate) => {
      delivered.push([event.seq, history]);
      if (immediate) direct.push(event.seq);
    },
    () => failures++,
    (reading) => replay.push(reading),
  );
  return { stream, reads, delivered, direct, replay, failures: () => failures };
}
test("global interleaving needs no repair; a missing session event stalls delivery and overlaps only once", async () => {
  const { stream, reads, delivered, direct, replay, failures } = setup();
  stream.receive(event(3, 0));
  stream.receive({ ...event(4, 0), sessionId: "other" });
  stream.receive(event(7, 3));
  assert.equal(reads.length, 0);
  assert.deepEqual(replay, []);
  stream.receive(event(11, 9));
  assert.deepEqual(replay, [true]);
  stream.receive(event(11, 9));
  stream.receive(event(9, 7));
  stream.receive(event(14, 11));
  assert.deepEqual(
    reads.map((r) => r.cursor),
    [7],
  );
  assert.deepEqual(delivered, [
    [3, false],
    [7, false],
  ]);
  reads[0]!.resolve(page([event(9, 7)], false));
  await setImmediate();
  assert.equal(reads[1]!.cursor, 9);
  stream.receive(event(19, 17));
  reads[1]!.resolve(page([event(11, 9), event(14, 11)]));
  await setImmediate();
  assert.equal(reads[2]!.cursor, 14);
  assert.deepEqual(replay, [true]);
  reads[2]!.resolve(page([event(17, 14), event(19, 17)]));
  await setImmediate();
  stream.receive(event(19, 17));
  assert.deepEqual(
    delivered.map((x) => x[0]),
    [3, 7, 9, 11, 14, 17, 19],
  );
  stream.receive(event(20, 19));
  assert.deepEqual(direct, [3, 7, 20]);
  assert.deepEqual(replay, [true, false]);
  assert.equal(failures(), 0);
});
test("legacy events are readable and use a persisted page to disambiguate jumps", async () => {
  const { stream, reads, delivered } = setup();
  for (const v of [-1, 0.1, 2, 3, Number.MAX_SAFE_INTEGER + 1, null, "1"])
    assert(!isCoraxEvent({ ...event(2), previousSessionSeq: v }));
  assert(isCoraxEvent(event(2)) && isCoraxEvent(event(2, 0)));
  stream.receive(event(1));
  stream.receive(event(8));
  reads[0]!.resolve(page([event(4), event(8)]));
  await setImmediate();
  assert.deepEqual(
    delivered.map((x) => x[0]),
    [1, 4, 8],
  );
});
test("live exit overlapping cold restore is delivered once as live; a discarded selection cannot commit", async () => {
  const { stream, reads, delivered, direct, failures } = setup();
  const restore = stream.restore();
  const exit = { ...event(5, 2), type: "runner.exited" as const };
  stream.receive(exit);
  reads[0]!.resolve(page([event(2, 0), exit]));
  await restore;
  stream.receive(exit);
  stream.receive(event(8, 7));
  stream.dispose();
  reads[1]!.resolve(page([event(7, 5), event(8, 7)]));
  await setImmediate();
  assert.deepEqual(delivered, [
    [2, true],
    [5, false],
  ]);
  assert.deepEqual(direct, []);
  assert.equal(failures(), 0);
});
test("tool activity and observation frames are delivered once across replay and reconnect overlap", async () => {
  const { stream, reads, delivered, direct, failures } = setup();
  const started = {
    ...event(1, 0),
    type: "activity.updated" as const,
    payload: { kind: "tool", action: "command", status: "running" },
  };
  const observed = {
    ...event(2, 1),
    type: "agent.observed" as const,
    payload: { kind: "api", responses: [{ status: "streaming" }] },
  };
  const completed = {
    ...event(3, 2),
    type: "activity.updated" as const,
    payload: { kind: "tool", action: "command", status: "completed" },
  };

  stream.receive(started);
  stream.receive(completed);
  assert.deepEqual(delivered, [[1, false]]);
  assert.equal(reads.length, 1);

  // The persisted page overlaps the live completion. The same event must be
  // committed once, and its adjacent observation must not be lost.
  reads[0]!.resolve(page([observed, completed]));
  await setImmediate();
  stream.receive(completed);
  stream.receive(observed);

  assert.deepEqual(
    delivered.map(([seq]) => seq),
    [1, 2, 3],
  );
  assert.deepEqual(direct, [1]);
  assert.equal(failures(), 0);
});
test("gap replay preserves compaction before the latest context usage", async () => {
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: "s",
    threadId: "main",
    turnId: "root",
  };
  const delivered: [number, boolean, boolean][] = [];
  const projected: (number | undefined)[] = [];
  const replay: boolean[] = [];
  const reads: {
    cursor: number;
    resolve: (result: CoraxCommandResultEnvelope) => void;
  }[] = [];
  let failures = 0;
  const stream = new SessionStream(
    "s",
    "main",
    0,
    (sessionId, cursor) =>
      new Promise((resolve) => {
        assert.equal(sessionId, "s");
        reads.push({ cursor, resolve });
      }),
    (item, historical, direct) => {
      delivered.push([item.seq, historical, direct]);
      state = conversationReducer(state, {
        type: "runner_event",
        event: item,
        live: !historical,
        direct,
      });
      const projectedChild = state.instances?.find(
        (row) => row.thread === "child",
      );
      projected.push(
        projectedChild
          ? visibleWindow(projectedChild, true)?.percent
          : undefined,
      );
    },
    () => failures++,
    (reading) => replay.push(reading),
  );
  const started: CoraxEvent = {
    ...event(1, 0),
    threadId: "main",
    turnId: "root",
    type: "turn.started",
    payload: { source: "native", nativeThread: "main", model: "same" },
  };
  const child: CoraxEvent = {
    ...event(2, 1),
    threadId: "main",
    turnId: "root",
    type: "agent.observed",
    payload: {
      version: 1,
      kind: "child",
      nativeThread: "child",
      nativeTurn: "child-turn",
      parent: "main",
      model: "same",
      status: "running",
    },
  };
  const usage = (seq: number, input: number, total: number): CoraxEvent => ({
    ...event(seq, seq - 1),
    threadId: "main",
    turnId: "root",
    type: "agent.observed",
    payload: {
      version: 1,
      kind: "usage",
      nativeThread: "child",
      nativeTurn: "child-turn",
      usage: { input, total, window: 50 },
    },
  });
  const compacted: CoraxEvent = {
    ...event(4, 3),
    threadId: "main",
    turnId: "root",
    type: "agent.observed",
    payload: {
      version: 1,
      kind: "compacted",
      nativeThread: "child",
      nativeTurn: "child-turn",
    },
  };

  // Establish a live cursor and a visible pre-compaction reading.
  stream.receive(started);
  stream.receive(child);
  stream.receive(usage(3, 20, 30));
  const before = state.instances?.find((row) => row.thread === "child");
  assert.equal(before?.observationSeq, 3);
  assert.equal(visibleWindow(before!, true)?.percent, 40);
  assert.equal(state.monitorNotice?.eventId, "e2");
  assert.equal(state.monitorNotice?.kind, "child");
  if (state.monitorNotice?.kind === "child")
    assert.equal(
      state.monitorNotice.instanceKey,
      state.instances?.find((row) => row.thread === "child")?.key,
    );

  // seq=4 is missing from the live stream. The next frame stalls until the
  // persisted replay returns compacted and the overlapping live usage.
  stream.receive(usage(5, 30, 40));
  assert.deepEqual(
    reads.map((read) => read.cursor),
    [3],
  );
  assert.deepEqual(replay, [true]);
  assert.deepEqual(
    delivered.map(([seq]) => seq),
    [1, 2, 3],
  );
  assert.equal(
    state.instances?.find((row) => row.thread === "child")?.observationSeq,
    3,
  );
  assert.deepEqual(projected, [undefined, undefined, 40]);
  reads[0]!.resolve(page([compacted, usage(5, 30, 40)]));
  await setImmediate();

  const after = state.instances?.find((row) => row.thread === "child");
  assert.deepEqual(
    delivered.map(([seq]) => seq),
    [1, 2, 3, 4, 5],
  );
  assert.equal(after?.observationSeq, 5);
  assert.equal(after?.compacted, false);
  assert.equal(after?.usage?.input, 30);
  assert.equal(after?.lastTotal, 40);
  assert.equal(visibleWindow(after!, true)?.percent, 60);
  assert.deepEqual(projected, [undefined, undefined, 40, undefined, 60]);
  assert.deepEqual(
    delivered.map(([, historical, direct]) => [historical, direct]),
    [
      [false, true],
      [false, true],
      [false, true],
      [false, false],
      [false, false],
    ],
  );
  assert.deepEqual(replay, [true, false]);
  assert.equal(failures, 0);
  assert.equal(state.lastSequence, 5);
  assert.equal(state.monitorNotice?.eventId, "e2");
  assert.equal(state.monitorNotice?.kind, "child");
  if (state.monitorNotice?.kind === "child")
    assert.equal(
      state.monitorNotice.instanceKey,
      state.instances?.find((row) => row.thread === "child")?.key,
    );
});
test("missing or conflicting trigger, wrong thread, bad cursor and stalled pages fail before unsafe delivery", async () => {
  for (const bad of [
    page([]),
    page([], false, 1),
    page([event(2, 1)]),
    page([event(2, 1), event(4, 2)]),
    page([event(2, 1), { ...event(3, 2), eventId: "changed" }]),
    page([event(3, 2)]),
    page([{ ...event(2, 1), threadId: "wrong" }, event(3, 2)]),
    page([event(2, 1), event(3, 2)], true, 2),
    { ...page([event(2, 1), event(3, 2)]), sessionId: "other" },
  ]) {
    const { stream, reads, delivered, replay, failures } = setup(1);
    stream.receive(event(3, 2));
    reads[0]!.resolve(bad);
    await setImmediate();
    stream.receive(event(4, 3));
    assert.equal(failures(), 1);
    assert.deepEqual(replay, [true]);
    assert.deepEqual(delivered, []);
  }
  const { stream, reads } = setup(5);
  const restore = stream.restore();
  reads[0]!.resolve(page([], true, 6));
  await assert.rejects(restore, /event_replay_incomplete/);
});
test("conflicting duplicate and queue exhaustion close the stream only once", () => {
  const a = setup();
  a.stream.receive(event(1, 0));
  a.stream.receive({ ...event(1, 0), eventId: "conflict" });
  assert.equal(a.failures(), 1);
  const b = setup();
  for (let i = 2; i < 2053; i++) b.stream.receive(event(i, i - 1));
  assert.equal(b.reads.length, 1);
  assert.equal(b.failures(), 1);
  assert.deepEqual(b.delivered, []);
});

for (const last of ["complete", "more", "live gap"]) {
  test(`restore stops at 128 pages with a final ${last} signal`, async () => {
    const cursors: number[] = [];
    const delivered: [number, boolean, boolean][] = [];
    const stream = new SessionStream(
      "s",
      "t",
      0,
      async (_, cursor) => {
        cursors.push(cursor);
        const next = event(cursor + 1, cursor);
        if (cursors.length === 128) {
          stream.receive(next);
          if (last === "live gap") stream.receive(event(130, 129));
          return page([next], last !== "more");
        }
        return page([next], false);
      },
      (item, historical, direct) =>
        delivered.push([item.seq, historical, direct]),
      () => assert.fail("unexpected live failure"),
    );
    if (last === "complete") await stream.restore();
    else await assert.rejects(stream.restore(), /event_replay_incomplete/);
    assert.deepEqual(
      cursors,
      Array.from({ length: 128 }, (_, i) => i),
    );
    assert.deepEqual(
      delivered,
      Array.from({ length: 128 }, (_, i) => [i + 1, i < 127, false]),
    );
    stream.dispose();
  });
}
