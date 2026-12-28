import assert from "node:assert/strict";
import test from "node:test";
import { mergeMessageHits } from "../src/app/message-search.js";

const hit = {
  id: "a",
  threadId: "first",
  seq: 36,
  occurredAt: "2026-12-27T00:00:00.000Z",
  excerpt: "payment",
};
const workspace = "/project-a";
test("older matches do not replace a newer question; cross-workspace, changed identity and stalled cursors fail", () => {
  const head = mergeMessageHits(workspace, {
    workspace,
    hits: [hit],
    nextBefore: 32,
  });
  const older = { ...hit, seq: 27, excerpt: "previous payment" };
  const other = { ...hit, id: "b", threadId: "second", seq: 26 };
  assert.deepEqual(
    mergeMessageHits(workspace, { workspace, hits: [older, other] }, head).hits,
    [hit, other],
  );
  for (const patch of [
    { workspace: "/project-b" },
    { hits: [{ ...older, threadId: "second" }] },
    { hits: [hit] },
    { hits: [], nextBefore: 32 },
  ])
    assert.throws(
      () =>
        mergeMessageHits(
          workspace,
          { workspace, hits: [older], ...patch },
          head,
        ),
      /history_unavailable/,
    );
});
