import test from "node:test";
import assert from "node:assert/strict";
import type { CoraxEvent } from "@corax/protocol";
import {
  defaultNotices,
  allows,
} from "../src/features/notifications/policy.js";
import {
  defaultPreferences,
  decodePreferencesJson,
  encodePreferences,
} from "../src/features/preferences/model.js";
import {
  currentItem,
  signalFor,
  type Signal,
} from "../src/features/notifications/projection.js";
import { conversationReducer } from "../src/app/conversation-reducer.js";
import {
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-state.js";
import { retryFixture } from "./workflow-retry-fixture.js";
const p = { ...defaultNotices, enabled: true, quiet: true };
const time = (h: number, m = 0) => new Date(2026, 11, 23, h, m);
test("quiet hours are local, start inclusive and end exclusive, including overnight and all day", () => {
  for (const [h, m, ok] of [
    [21, 59, true],
    [22, 0, false],
    [0, 1, false],
    [7, 59, false],
    [8, 0, true],
  ] as const)
    assert.equal(allows(p, "input", false, time(h, m)), ok);
  const day = { ...p, start: "08:00", end: "12:00" };
  assert.equal(allows(day, "completed", false, time(10)), false);
  assert.equal(allows(day, "completed", false, time(12)), true);
  assert.equal(
    allows({ ...day, start: day.end }, "completed", false, time(22)),
    false,
  );
  assert.equal(
    allows({ ...p, failed: false }, "failed", false, time(12)),
    false,
  );
  assert.equal(allows(p, "input", true, time(12)), false);
  assert.equal(allows(defaultNotices, "approval", false, time(12)), false);
});
test("old or malformed settings never opt in; persisted categories and hours round trip", () => {
  for (const notices of [
    undefined,
    { enabled: 1, start: "24:01", end: "7:00", secret: "no" },
  ])
    assert.deepEqual(
      decodePreferencesJson(
        JSON.stringify({ schemaVersion: 1, general: { notices } }),
      ).general.notices,
      defaultNotices,
    );
  const custom = { ...p, review: false, end: "05:42" };
  assert.deepEqual(
    decodePreferencesJson(
      encodePreferences({
        ...defaultPreferences,
        general: { ...defaultPreferences.general, notices: custom },
      }),
    ).general.notices,
    custom,
  );
});
const c: ConversationUiState = {
  ...initialConversationState,
  sessionId: "s",
  threadId: "root",
  turnId: "t",
  turnStatus: "running",
  messages: [
    { id: "a", role: "assistant", replyTurnId: "t", text: "private answer" },
  ],
};
const event: CoraxEvent = {
  version: 1,
  type: "turn.completed",
  sessionId: "s",
  threadId: "root",
  turnId: "t",
  seq: 1,
  eventId: "one",
  occurredAt: time(10).toISOString(),
  payload: {},
};
function reduce(e: CoraxEvent, live = true, direct = true, state = c) {
  return conversationReducer(state, {
    type: "runner_event",
    event: e,
    live,
    direct,
  });
}
test("only a directly accepted terminal can notify; replays, duplicate, wrong scope and control turns stay silent", () => {
  const done = reduce(event);
  assert.deepEqual(done.desktopSignals, [
    {
      category: "completed",
      item: { id: "s", thread: "root", kind: "unread", ref: "1" },
    },
  ]);
  assert.equal(reduce(event, true, true, done).desktopSignals?.length, 1);
  for (const state of [
    reduce(event, false, true),
    reduce(event, true, false),
    reduce({ ...event, threadId: "other" }),
    reduce({ ...event, turnId: "other" }),
    reduce({ ...event, type: "turn.interrupted" }),
    reduce(event, true, true, { ...c, messages: [] }),
    reduce(event, true, true, { ...c, orchestrationTurnIds: ["t"] }),
  ])
    assert.equal(state.desktopSignals, undefined);
  assert.equal(
    reduce({ ...event, type: "turn.failed" }).desktopSignals?.[0].category,
    "failed",
  );
});
test("an expired, resolved or rebound permission cannot be opened from the system", () => {
  const s: Signal = {
    category: "approval",
    item: {
      id: "s",
      thread: "root",
      turn: "t",
      kind: "approval",
      ref: "request",
      expires: 200,
    },
  };
  assert.equal(currentItem(s, c, [s.item], 199), s.item);
  assert.equal(currentItem(s, c, [s.item], 200), undefined);
  assert.equal(currentItem(s, c, [], 199), undefined);
  assert.equal(
    currentItem(s, { ...c, threadId: "other" }, [s.item], 199),
    undefined,
  );
  assert.equal(
    currentItem(s, c, [{ ...s.item, turn: "other" }], 199),
    undefined,
  );
});
test("only the matching pending plan and whole-run terminal qualify; a step or broken journal is silent", () => {
  const source = retryFixture();
  const view = source.plans![0];
  const plan = { revision: view.revision };
  const state = { ...c, sessionId: view.revision.sessionId };
  const scoped = { ...event, sessionId: view.revision.sessionId };
  const revised = { ...state, plans: [plan] };
  const signal = signalFor(state, revised, { ...scoped, type: "plan.revised" });
  assert.equal(signal?.category, "review");
  assert.equal(
    currentItem(signal!, { ...state, plans: [view] }, [], 0),
    undefined,
  );
  const fact = { ...source.facts![0], state: "completed" as const };
  const done = { ...state, plans: [view], facts: [fact] };
  const run = { ...scoped, type: "run.fact" as const };
  assert.equal(signalFor(state, done, run)?.category, "completed");
  assert.equal(
    signalFor(state, { ...done, runGaps: [fact.revisionId] }, run),
    undefined,
  );
  assert.equal(
    signalFor(state, { ...done, facts: [{ ...fact, stepId: "step" }] }, run),
    undefined,
  );
});
