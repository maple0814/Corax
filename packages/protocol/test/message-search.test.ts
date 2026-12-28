import assert from "node:assert/strict";
import test from "node:test";
import {
  isCoraxCommand,
  isCoraxCommandResultEnvelope,
  matchesResultTarget,
} from "@corax/protocol";

const command = { type: "session.search", query: "支付", before: 99 } as const;
const hit = {
  id: "a",
  threadId: "first",
  seq: 91,
  occurredAt: "2026-12-26T00:00:00Z",
  excerpt: "支付通知",
};
const messageSearch = { workspace: "/project", hits: [hit], nextBefore: 70 };
const response = {
  version: 1,
  kind: "result",
  ok: true,
  requestId: "find",
  messageSearch,
} as const;
test("local message lookup rejects undesired scope, empty or oversized queries and invalid sequences", () => {
  assert(isCoraxCommand(command));
  assert(isCoraxCommand({ type: command.type, query: "%_" }));
  for (const patch of [
    { query: " " },
    { query: "x".repeat(129) },
    { query: "abc\u202e" },
    { query: "foo\nbar" },
    { workspace: "/other" },
    { before: 0 },
    { before: 1.5 },
    { before: null },
    { before: Number.MAX_SAFE_INTEGER + 1 },
  ])
    assert(!isCoraxCommand({ ...command, ...patch }));
});
test("only the initiating lookup can consume a bounded, ordered page of unique conversations", () => {
  assert(isCoraxCommandResultEnvelope(response));
  assert(matchesResultTarget({ type: command.type }, response));
  assert(!matchesResultTarget({ type: "session.list" }, response));
  assert(
    !matchesResultTarget(
      { type: command.type },
      { ...response, messageSearch: undefined, sessions: [] },
    ),
  );
  for (const patch of [
    { nextBefore: 92 },
    { hits: [hit, { ...hit, seq: 80 }] },
    { hits: [hit, { ...hit, id: "b", seq: 92 }] },
    { hits: [{ ...hit, excerpt: "\u202etest" }] },
    { hits: [{ ...hit, excerpt: "x".repeat(161) }] },
    { hits: [{ ...hit, extra: "text" }] },
    {
      hits: Array.from({ length: 6 }, (_, i) => ({
        ...hit,
        id: String(i),
        seq: 91 - i,
      })),
    },
    { workspace: "" },
  ])
    assert(
      !isCoraxCommandResultEnvelope({
        ...response,
        messageSearch: { ...messageSearch, ...patch },
      }),
    );
  for (const patch of [
    { ok: false },
    { sessions: [] },
    { sessionId: "b" },
    { events: [] },
    { query: "hidden" },
  ])
    assert(!isCoraxCommandResultEnvelope({ ...response, ...patch }));
});
