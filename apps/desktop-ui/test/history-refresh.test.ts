import assert from "node:assert/strict";
import test from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import {
  isSessionHistoryRefreshEvent,
  refreshHistoryForLiveEvent,
} from "../src/app/history-refresh.js";

function event(type: CoraxEvent["type"]): CoraxEvent {
  return {
    version: 1,
    eventId: `history-refresh-${type}`,
    seq: 1,
    type,
    sessionId: "session-1",
    occurredAt: "2026-12-25T00:00:00.000Z",
    payload: {},
  };
}

test("live history events refresh once while historical and unrelated events do not", async () => {
  let calls = 0;
  let failures = 0;
  const refresh = () => {
    calls++;
    return Promise.resolve();
  };
  assert.equal(isSessionHistoryRefreshEvent(event("message.created")), true);
  assert.equal(isSessionHistoryRefreshEvent(event("agent.observed")), false);
  assert.equal(
    await refreshHistoryForLiveEvent(
      event("message.created"),
      false,
      refresh,
      () => true,
      () => failures++,
    ),
    true,
  );
  assert.equal(
    await refreshHistoryForLiveEvent(
      event("message.created"),
      true,
      refresh,
      () => true,
      () => failures++,
    ),
    false,
  );
  assert.equal(
    await refreshHistoryForLiveEvent(
      event("agent.observed"),
      false,
      refresh,
      () => true,
      () => failures++,
    ),
    false,
  );
  assert.equal(calls, 1);
  assert.equal(failures, 0);
});

test("refresh failures only surface while the connection remains current", async () => {
  let failure: string | undefined;
  const refresh = () => Promise.reject(new Error("history_unavailable"));
  await refreshHistoryForLiveEvent(
    event("message.created"),
    false,
    refresh,
    () => true,
    (key) => {
      failure = key;
    },
  );
  assert.equal(failure, "historyUnavailable");
  failure = undefined;
  await refreshHistoryForLiveEvent(
    event("message.created"),
    false,
    refresh,
    () => false,
    (key) => {
      failure = key;
    },
  );
  assert.equal(failure, undefined);
});
