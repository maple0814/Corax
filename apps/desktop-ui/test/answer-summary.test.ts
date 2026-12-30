import assert from "node:assert/strict";
import test from "node:test";
import { answerSummaries } from "../src/features/conversation/answer-summary.js";
import { conversationTimeline } from "../src/features/conversation/timeline.js";
import { turnDurationMilliseconds } from "../src/features/conversation/turn-timing.js";
const at = "2026-12-30T14:30:37.000Z";
const ended = "2026-12-30T14:32:00.000Z";
function timing(turnId: string, firstSeq: number) {
  return {
    turnId,
    firstSeq,
    terminalSeq: firstSeq + 2,
    startedAt: at,
    endedAt: ended,
    outcome: "completed" as const,
    nativeThread: "thread",
  };
}
function native(turnId: string, total: number) {
  return {
    turnId,
    source: "native" as const,
    nativeThread: "thread",
    usage: { input: 99, total, window: null },
    sampledAt: at,
  };
}
function answer(id: string, replyTurnId: string, text: string) {
  return { id, replyTurnId, text, role: "assistant" as const };
}
test("final clock freezes, copy joins only matching Markdown, native spend needs a contiguous baseline", () => {
  const t = timing("b", 6);
  assert.equal(turnDurationMilliseconds(t, Date.now()), 83000);
  assert.equal(
    turnDurationMilliseconds({ ...t, endedAt: "2026-12-30T14:00:00Z" }),
    undefined,
  );
  const state = {
    turnTimings: [timing("a", 1), t],
    turnUsages: [native("a", 8000), native("b", 10500)],
    messages: [
      { id: "q", role: "user" as const, text: "question" },
      answer("one", "b", "**A**"),
      answer("other", "a", "elsewhere"),
      answer("two", "b", "B"),
    ],
  };
  const { summaries } = answerSummaries(state);
  assert.equal(summaries.get("user:q")?.text, "question");
  assert(!summaries.has("assistant:one"));
  assert.equal(summaries.get("assistant:two")?.text, "**A**\n\nB");
  assert.equal(summaries.get("assistant:two")?.totals?.total, 2500);
  assert(!summaries.get("assistant:other")?.totals);
  state.turnTimings.splice(1, 0, timing("missing", 4));
  assert(!answerSummaries(state).summaries.get("assistant:two")?.totals);
});
test("failed and stopped output remains copyable; retry preserves one question and separate attempts", () => {
  const a = { ...timing("a", 2), outcome: "failed" as const };
  const b = {
    ...timing("b", 6),
    outcome: "interrupted" as const,
    retryMessageId: "retry",
  };
  const q = {
    role: "user" as const,
    id: "original",
    text: "request",
    firstSeq: 1,
  };
  const messages = [
    q,
    {
      ...answer("one", "a", "part"),
      firstSeq: 3,
      incomplete: "replyFailed" as const,
    },
    { ...q, id: "retry", firstSeq: 5 },
    {
      ...answer("two", "b", "stopped"),
      firstSeq: 7,
      incomplete: "replyStopped" as const,
    },
  ];
  const { summaries } = answerSummaries({
    messages,
    turnTimings: [a, b],
    turnUsages: [],
  });
  assert.equal(summaries.get("assistant:one")?.text, "part");
  assert.equal(summaries.get("assistant:two")?.text, "stopped");
  assert.deepEqual(
    conversationTimeline(messages, [], [], [a, b], false, true).map(
      (r) => r.key,
    ),
    ["original", "one", "two"],
  );
  assert.deepEqual(
    conversationTimeline(messages, [], [], [a, b], true).map((r) =>
      r.kind === "message" ? r.message.id : r.kind,
    ),
    ["original", "turnWork", "one", "turnWork", "two"],
  );
});
test("API snapshots replace previous readings; a missing receipt stays partial", () => {
  const response = { model: null, usage: { input: 5, output: 7, total: 12 } };
  const receipt = {
    source: "api" as const,
    sampledAt: at,
    turnId: "b",
    responses: [response, { model: null, usage: null }],
  };
  const { summaries } = answerSummaries({
    turnTimings: [{ ...timing("b", 2), nativeThread: undefined }],
    turnUsages: [receipt, receipt],
    messages: [answer("two", "b", "output")],
  });
  assert.equal(summaries.get("assistant:two")?.totals?.total, 12);
  assert(summaries.get("assistant:two")?.totals?.partial);
});
