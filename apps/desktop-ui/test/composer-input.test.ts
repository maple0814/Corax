import assert from "node:assert/strict";
import test from "node:test";
import {
  readMaterials,
  updateMaterials,
} from "../src/features/composer/materials.js";
import {
  queueAction,
  queuedInput,
  reorder,
} from "../src/features/composer/queue.js";
import { initialConversationState } from "../src/app/conversation-state.js";

test("file batches are atomic, validate UTF-8 and ignore stale reader results", async () => {
  const good = new File(["可读"], "ok.md");
  for (const f of [
    new File([new Uint8Array([255])], "bad.txt"),
    new File(["data"], ".env"),
    new File(["x"], "a.png", { type: "image/png" }),
    new File(["a".repeat(14000)], "big.txt"),
  ])
    await assert.rejects(readMaterials([good, f]));
  const items = await readMaterials([good, new File(["other"], "b.js")]);
  const state = updateMaterials({ items: [] }, { type: "read", id: "active" });
  assert.equal(
    updateMaterials(state, { type: "add", items, id: "stale" }),
    state,
  );
  const added = updateMaterials(state, { type: "add", items, id: "active" });
  assert.deepEqual(
    added.items.map((i) => i.text),
    ["可读", "other"],
  );
  const changed = updateMaterials(added, { type: "remove", item: items[0] });
  assert.deepEqual(
    updateMaterials(changed, { type: "clear", items: added.items }).items,
    [items[1]],
  );
});
test("a queue can advance only after the exact completed turn and with an identical target", () => {
  const items = ["a", "b", "c"].map((id) => ({
    id,
    target: "original",
    text: id,
    materials: [],
  }));
  const q = { items, after: "first" };
  const turn = {
    turnId: "first",
    firstSeq: 1,
    startedAt: "now",
    outcome: "completed" as const,
    terminalSeq: 5,
  };
  const state = {
    ...initialConversationState,
    turnTimings: [turn],
    turnStatus: "completed" as const,
  };
  assert.equal(queueAction(q, state, "original"), "send");
  for (const status of [
    "start_unknown",
    "failed",
    "interrupted",
    "idle",
    "interrupt_requested",
  ] as const)
    assert.equal(
      queueAction(q, { ...state, turnStatus: status }, "original"),
      "pause",
    );
  assert.equal(queueAction(q, state, undefined), "pause");
  assert.equal(queueAction(q, state, "new"), "pause");
  assert.equal(
    queueAction({ ...q, after: "other" }, state, "original"),
    "pause",
  );
  assert.equal(queueAction({ ...q, paused: true }, state, "original"), "wait");
  assert.equal(queueAction({ ...q, sending: "a" }, state, "original"), "wait");
  assert.deepEqual(
    reorder(items, "b", -1).map((i) => i.id),
    ["b", "a", "c"],
  );
  assert(!queuedInput("/plan task", []));
  assert(!queuedInput("/corax orchestrate task", []));
  assert(queuedInput("ordinary", []));
});
