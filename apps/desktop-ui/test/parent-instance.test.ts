import assert from "node:assert/strict";
import test from "node:test";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import type { CoraxEvent } from "@corax/protocol";
import { instanceTree } from "../src/features/workbench/instance-tree.js";
import { nativeFlow } from "../src/features/workbench/native-flow.js";

function fixture(live: boolean, extra = 252) {
  let state = live
    ? {
        ...initialConversationState,
        sessionId: "s",
        threadId: "logical",
        turnStatus: "starting" as const,
      }
    : initialConversationState;
  let seq = 0;
  const emit = (type: CoraxEvent["type"], payload: CoraxEvent["payload"]) => {
    state = conversationReducer(state, {
      type: "runner_event",
      live,
      event: {
        version: 1,
        type,
        eventId: "e" + ++seq,
        seq,
        sessionId: "s",
        threadId: "logical",
        turnId: "root",
        occurredAt: new Date(seq * 1000).toISOString(),
        payload,
      },
    });
  };
  const child = (
    nativeThread: string,
    nativeTurn: string,
    parent: string,
    status = "running",
  ) =>
    emit("agent.observed", {
      version: 1,
      kind: "child",
      model: "same",
      nativeThread,
      nativeTurn,
      parent,
      status,
    });
  emit("turn.started", {
    source: "native",
    nativeThread: "main",
    model: "same",
  });
  child("worker", "old", "main");
  child("branch", "branch", "worker");
  child("leaf", "leaf", "branch");
  child("worker", "old", "main", "completed");
  child("worker", "next", "main");
  child("leaf", "leaf", "worker", "completed");
  for (let i = 0; i < extra; i++) child("extra" + i, "extra" + i, "main");
  return state;
}

test("evicting the oldest completed parent keeps its lower subtree intact in the monitor and native workflow", () => {
  const state = fixture(true);
  const rows = state.instances!;
  assert.equal(rows.length, 256);
  assert.deepEqual(rows, fixture(false).instances);
  assert(!rows.some((r) => r.turn === "old"));
  const branch = rows.find((r) => r.turn === "branch")!;
  const leaf = rows.find((r) => r.turn === "leaf")!;
  const tree = instanceTree(rows);
  assert.deepEqual([...tree.detached], [branch.key]);
  assert.equal(tree.depth.get(leaf.key), 1);
  assert.equal(tree.order.indexOf(leaf), tree.order.indexOf(branch) + 1);
  assert.equal(leaf.state, "running");
  assert.deepEqual(
    nativeFlow(state, true)
      .runs[0].steps.filter(
        (x) =>
          x.kind === "child" && (x.instance === branch || x.instance === leaf),
      )
      .map((x) => x.kind === "child" && x.parentSeq),
    [undefined, branch.firstSeq],
  );
});

test("the parent link pins the first turn and rejects conflicts, late replacements and missing evidence", () => {
  const state = fixture(false, 0);
  const rows = state.instances!;
  const old = rows.find((r) => r.turn === "old")!;
  const branch = rows.find((r) => r.turn === "branch")!;
  const leaf = rows.find((r) => r.turn === "leaf")!;
  assert.equal(instanceTree(rows).parents.get(branch.key), old);
  for (const patch of [
    { firstSeq: 1, nativeReceipt: { start: 1 } },
    { nativeReceipt: { start: 2, end: 3 } },
    { root: "wrong" },
    { thread: "unknown" },
    { api: true },
    { turn: undefined },
  ]) {
    const changed = rows.map((x) => (x === old ? { ...old, ...patch } : x));
    const tree = instanceTree(changed);
    assert(!tree.parents.has(branch.key));
    assert(tree.detached.has(branch.key));
    assert.equal(tree.parents.get(leaf.key), branch);
    const step = nativeFlow(
      { ...state, instances: changed },
      false,
    ).runs[0].steps.find((x) => x.seq === branch.firstSeq);
    assert(step?.kind === "child" && !step.parentSeq);
  }
  for (const invalid of [
    [...rows, old],
    rows.filter((x) => x !== old),
    rows.map((x) => (x === branch ? { ...x, parentFirstSeq: undefined } : x)),
  ]) {
    assert(!instanceTree(invalid).parents.has(branch.key));
  }
});
