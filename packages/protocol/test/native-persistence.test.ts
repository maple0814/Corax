import assert from "node:assert/strict";
import test from "node:test";
import { isCoraxCommandResultEnvelope as valid } from "../src/index.js";

test("native storage describes only an acknowledged create or compatible open, never a pending rebuild", () => {
  const create = {
    version: 1,
    kind: "result",
    requestId: "q",
    ok: true,
    sessionId: "a",
    threadId: "t",
  };
  const live = { ...create, readOnly: false, continuation: "live" };
  const replay = { ...create, readOnly: true, continuation: "replay" };
  assert(valid(create) && valid(live) && valid(replay));
  assert(!valid({ ...live, nativePersistence: "persistent", status: "other" }));
  for (const nativePersistence of ["temporary", "persistent", "legacy"]) {
    const field = { nativePersistence };
    for (const base of [create, live])
      assert.equal(
        valid({ ...base, ...field }),
        nativePersistence !== "legacy",
      );
    assert.equal(
      valid({ ...live, ...field, continuation: "resume" }),
      nativePersistence === "persistent",
    );
    assert(valid({ ...replay, ...field }));
    assert(valid({ ...replay, ...field, continuation: "rebuild" }));
    assert(!valid({ ...replay, ...field, rebuildPending: true }));
  }
  for (const patch of [
    { nativePersistence: true },
    { nativePersistence: "forever" },
    { nativePersistence: null },
    { ok: false },
    { threadId: undefined },
    { sessionId: undefined },
    { readOnly: true },
    { turnId: "x" },
    { nativeHistory: [] },
    { error: { code: "failed", message: "err" } },
    { events: [], nextSeq: 0, replayComplete: true },
  ])
    assert(
      !valid({ ...create, nativePersistence: "temporary", ...patch }),
      JSON.stringify(patch),
    );
});
