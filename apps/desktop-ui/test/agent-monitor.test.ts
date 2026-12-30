import { test } from "node:test";
import assert from "node:assert/strict";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import type { CoraxEvent } from "@corax/protocol";
import {
  contextAlert,
  instanceTree,
  visibleWindow,
} from "../src/features/workbench/instance-tree.js";
import type { Instance } from "../src/features/workbench/agent-projection.js";
test("first live child opens once per native turn, never for a previously observed root or another session", () => {
  let state = initialConversationState;
  const emit = (
    type: CoraxEvent["type"],
    turnId: string,
    payload: CoraxEvent["payload"],
    live = true,
    sessionId = "s",
  ) => {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      live,
      event: {
        version: 1,
        type,
        turnId,
        sessionId,
        threadId: "main",
        payload,
        seq,
        eventId: `e${seq}`,
        occurredAt: new Date().toISOString(),
      },
    });
    return state.monitorNotice;
  };
  const main = { source: "native", nativeThread: "main" };
  const child = {
    version: 1,
    kind: "child",
    nativeThread: "a",
    nativeTurn: "one",
    model: "same",
    parent: "main",
    status: "running",
  };
  assert(!emit("turn.started", "old", main, false));
  assert(!emit("agent.observed", "old", child, false));
  assert(!emit("agent.observed", "old", { ...child, nativeThread: "b" }));
  emit("turn.completed", "old", {});
  emit("turn.started", "new", main);
  assert(!emit("message.delta", "new", { delta: "Created ten agents" }));
  assert(!emit("agent.observed", "new", child, true, "other"));
  assert(!emit("agent.observed", "new", { ...child, parent: "a" }));
  const notice = emit("agent.observed", "new", child);
  assert.equal(notice?.kind, "child");
  if (notice?.kind === "child") {
    const projected = state.instances?.find(
      (item) => item.role === "child" && item.key === notice.instanceKey,
    );
    assert(projected);
    assert.equal(projected.firstSeq, projected.nativeReceipt?.start);
  }
  assert.equal(emit("agent.observed", "new", child), notice);
  assert.equal(
    emit("agent.observed", "new", { ...child, nativeThread: "b" }),
    notice,
  );
  emit("turn.completed", "new", {});
  emit("turn.started", "third", main);
  assert.notEqual(emit("agent.observed", "third", child), notice);
});
test("nested rows stay with their observed parent turn when its thread starts another turn", () => {
  let state = initialConversationState;
  let seq = 0;
  function emit(type: CoraxEvent["type"], payload: CoraxEvent["payload"]) {
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        version: 1,
        type,
        eventId: `e${++seq}`,
        seq,
        sessionId: "s",
        threadId: "th",
        turnId: "root",
        occurredAt: new Date(1700000000000 + seq).toISOString(),
        payload,
      },
    });
  }
  emit("turn.started", {
    source: "native",
    nativeThread: "main",
    model: "same",
  });
  const child = (
    nativeThread: string,
    nativeTurn: string,
    parent: string,
    status = "running",
  ) =>
    emit("agent.observed", {
      version: 1,
      kind: "child",
      nativeThread,
      nativeTurn,
      model: "same",
      parent,
      status,
    });
  child("worker", "first", "main");
  child("leaf", "old-leaf", "worker");
  child("worker", "first", "main", "completed");
  child("worker", "second", "main");
  child("leaf", "old-leaf", "worker", "completed");
  child("new", "new-leaf", "worker");
  const rows = state.instances!;
  assert.deepEqual(
    instanceTree(rows).order.map((r) => r.turn),
    ["root", "second", "new-leaf", "first", "old-leaf"],
  );
  const missing = instanceTree(rows.filter((r) => r.turn !== "first"));
  assert.deepEqual(
    [...missing.detached],
    [rows.find((r) => r.turn === "old-leaf")!.key],
  );
});
test("observed child is unique; chat claims cannot add agents; closed contexts never revive and compacted contexts need newer usage", () => {
  let s = initialConversationState;
  let seq = 0;
  function emit(
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    sessionId = "s",
  ) {
    const event: CoraxEvent = {
      version: 1,
      type,
      eventId: `e${++seq}`,
      seq,
      sessionId,
      threadId: "th",
      turnId: "one",
      payload,
      occurredAt: new Date().toISOString(),
    };
    s = conversationReducer(s, { type: "runner_event", event });
  }
  emit("turn.started", {
    source: "native",
    nativeThread: "main",
    model: "same",
  });
  emit("message.delta", { delta: "Started ten assistants" });
  const base = { version: 1, nativeThread: "worker", nativeTurn: "two" };
  const child = {
    ...base,
    kind: "child",
    model: "same",
    parent: "main",
    status: "running",
  };
  emit("agent.observed", child);
  emit("agent.observed", child);
  for (let i = 1; i <= 100; i++)
    emit("agent.observed", {
      ...base,
      kind: "usage",
      usage: { input: i, total: i * 2, window: null },
    });
  assert.equal(s.instances?.length, 2);
  assert.equal(s.instances?.find((x) => x.role === "child")?.usage?.input, 100);
  emit("agent.observed", { ...base, kind: "compacted" }, "other");
  assert.equal(s.instances?.find((x) => x.role === "child")?.usage?.input, 100);
  emit("agent.observed", { ...base, kind: "compacted" });
  emit("agent.observed", {
    ...base,
    kind: "usage",
    usage: { input: 99, total: 198, window: 1000 },
  });
  assert.equal(s.instances?.find((x) => x.role === "child")?.usage?.input, 99);
  emit("agent.observed", { ...child, parent: "another" });
  assert.equal(s.instances?.find((x) => x.role === "child")?.parent, "main");
  emit("turn.completed", {});
  emit("agent.observed", child);
  assert.equal(s.instances?.find((x) => x.role === "main")?.state, "completed");
  assert.equal(s.instances?.find((x) => x.role === "child")?.state, "unknown");
  assert(!conversationReducer(s, { type: "reset" }).instances);
});

test("a child whose first retained observation is terminal remains visible in the instance tree", () => {
  let state = initialConversationState;
  const emit = (type: CoraxEvent["type"], payload: CoraxEvent["payload"]) => {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        version: 1,
        type,
        eventId: `terminal-child-${seq}`,
        seq,
        sessionId: "s",
        threadId: "main",
        turnId: "root",
        occurredAt: new Date(seq * 1000).toISOString(),
        payload,
      },
    });
  };
  emit("turn.started", {
    source: "native",
    nativeThread: "main",
    model: "same",
  });
  emit("agent.observed", {
    version: 1,
    kind: "child",
    nativeThread: "child",
    nativeTurn: "child-turn",
    model: "same",
    parent: "main",
    status: "failed",
  });
  const child = state.instances?.find((item) => item.thread === "child");
  assert(child);
  assert.equal(child.role, "child");
  assert.equal(child.state, "failed");
  assert(child.end);
  assert.deepEqual(
    instanceTree(state.instances!).order.map((item) => item.thread),
    ["main", "child"],
  );
});

test("same-model branches stay adjacent, missing parents stay separate and stale readings have no percentage", () => {
  const row = (thread: string, parent?: string, root = "turn"): Instance => ({
    key: thread,
    thread,
    parent,
    root,
    role: parent ? "child" : "main",
    model: "same",
    start: "2026-12-01T00:00:00Z",
    updated: "2026-12-01T00:01:00Z",
    state: "running",
    usage: { input: 85, total: 100, window: 100 },
  });
  const main = row("main");
  const tree = instanceTree([
    row("b", "main"),
    row("orphan", "main", "other"),
    main,
    row("a", "main"),
    row("c", "a"),
  ]);
  assert.deepEqual(
    tree.order.map((x) => x.key),
    ["main", "a", "c", "b", "orphan"],
  );
  assert.equal(tree.depth.get("c"), 2);
  assert.deepEqual([...tree.detached], ["orphan"]);
  assert.equal(visibleWindow(main, true)?.percent, 85);
  assert.equal(visibleWindow(main, false), undefined);
  assert.equal(
    visibleWindow({ ...main, state: "unknown", end: main.updated }, true),
    undefined,
  );
});

test("context thresholds never round up an input that is still below the limit", () => {
  const sample = (input: number, window: number): Instance => ({
    key: "sample",
    role: "main",
    state: "running",
    start: "2026-12-01T00:00:00Z",
    updated: "2026-12-01T00:01:00Z",
    usage: { input, window, total: Number.MAX_SAFE_INTEGER },
  });
  for (const threshold of [50, 80, 100]) {
    assert.equal(
      visibleWindow(sample(threshold * 100 - 1, 10000), true)?.percent,
      threshold - 1,
    );
    assert.equal(
      visibleWindow(sample(threshold * 100, 10000), true)?.percent,
      threshold,
    );
  }
  assert.deepEqual(visibleWindow(sample(9950, 10000), true), {
    percent: 99,
    remaining: 50,
  });
  // The exact ratio is just under 80%, but the double-precision product rounds up.
  assert.equal(
    visibleWindow(sample(7205759403792791, 9007199254740989), true)?.percent,
    79,
  );
  assert.equal(visibleWindow(sample(101, 100), true), undefined);
});

test("only current, active instances with a known window can raise a context alert", () => {
  const item: Instance = {
    key: "worker",
    role: "child",
    state: "running",
    start: "2026-12-01T00:00:00Z",
    updated: "2026-12-01T00:01:00Z",
    usage: { input: 80, total: 32000, window: 100 },
  };
  assert(contextAlert(item, true, 80));
  assert(contextAlert({ ...item, state: "stopping" }, true, 80));
  assert(!contextAlert(item, true, 81));
  for (const threshold of [Number.NaN, Number.POSITIVE_INFINITY, -1, 101])
    assert(!contextAlert(item, true, threshold));
  assert(!contextAlert(item, false, 80));
  for (const patch of [
    { state: "completed", end: item.updated },
    { state: "waiting" },
    { state: "unknown" },
    { compacted: true },
    { usage: undefined },
    { usage: { input: 80, window: null, total: 32000 } },
  ] as const)
    assert(!contextAlert({ ...item, ...patch }, true, 80));
});

test("a bound native child survives its parent's answer and settles only on its own receipt", () => {
  let state = initialConversationState;
  const emit = (type: CoraxEvent["type"], payload: CoraxEvent["payload"]) => {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        type,
        payload,
        version: 1,
        turnId: "parent",
        threadId: "main",
        sessionId: "s",
        eventId: "e" + seq,
        seq,
        occurredAt: new Date(seq * 1000).toISOString(),
      },
    });
  };
  const child = {
    version: 1,
    kind: "child",
    nativeThread: "worker",
    nativeTurn: "job",
    model: "same",
    parent: "main",
    source: "native_subagent",
    status: "running",
  };
  emit("turn.started", { source: "native", nativeThread: "main" });
  emit("agent.observed", child);
  emit("turn.completed", {});
  const task = () => state.instances?.find((x) => x.role === "child");
  assert.equal(task()?.state, "running");
  assert.equal(task()?.end, undefined);
  emit("agent.observed", { ...child, nativeTurn: "unknown" });
  assert.equal(state.instances?.length, 2);
  emit("agent.observed", { ...child, status: "completed" });
  assert.equal(task()?.state, "completed");
  assert(task()?.end);
  emit("agent.observed", child);
  assert.equal(task()?.state, "completed");
});
