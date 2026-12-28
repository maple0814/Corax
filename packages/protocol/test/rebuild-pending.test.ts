import assert from "node:assert/strict";
import test from "node:test";
import { isCoraxCommandResultEnvelope as valid } from "../src/index.js";

test("only a successful read-only replay open may report a pending rebuild", () => {
  const open = {
    version: 1,
    kind: "result",
    requestId: "open",
    sessionId: "A",
    threadId: "stream",
    ok: true,
    readOnly: true,
    continuation: "replay",
  };
  const pending = { ...open, rebuildPending: true };
  assert(valid(open));
  assert(valid({ ...open, continuation: "rebuild" }));
  assert(valid(pending));
  for (const patch of [
    { rebuildPending: false },
    { rebuildPending: "true" },
    { rebuildPending: null },
    { readOnly: false },
    { continuation: "resume", readOnly: false },
    { continuation: "live", readOnly: false },
    { continuation: "rebuild" },
    { continuation: undefined },
    { sessionId: undefined },
    { threadId: undefined },
    { rebuild: { summary: "other", digest: "a".repeat(64) } },
    { nativeHistory: [] },
    { events: [], replayComplete: true, nextSeq: 0 },
    { turnId: "unrelated" },
  ])
    assert(!valid({ ...pending, ...patch }), JSON.stringify(patch));
});
