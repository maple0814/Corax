import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import { SqliteStore } from "../src/persistence/sqlite-store.js";
import { fitHistory } from "../src/context/reference-budget.js";

function historyFixture(t: TestContext) {
  const workspace = mkdtempSync(join(tmpdir(), "corax-rounds-"));
  const store = new SqliteStore(join(workspace, "db", "history.sqlite"));
  t.after(() => {
    store.close();
    rmSync(workspace, { recursive: true, force: true });
  });
  const occurredAt = new Date().toISOString();
  const sessionId = "session";
  const threadId = "thread";
  store.saveSession({
    id: sessionId,
    threadId,
    workspace,
    status: "idle",
    createdAt: occurredAt,
    updatedAt: occurredAt,
    contextSnapshot: {},
  });
  let seq = 0;
  function append(
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    turnId?: string,
    itemId?: string,
  ) {
    seq++;
    store.appendEvent({
      version: 1,
      type,
      seq,
      eventId: `event-${seq}`,
      sessionId,
      threadId,
      occurredAt,
      payload,
      turnId,
      itemId,
    });
    return seq;
  }
  return {
    append,
    user(text: string) {
      return append("message.created", {
        role: "user",
        text,
        messageId: `question-${seq}`,
      });
    },
    read: () => {
      const history = store.recentHistory(sessionId, threadId);
      const projected = fitHistory(history, 12 * 1024, 96 * 1024);
      return {
        ...history,
        text: projected.content,
        truncated: projected.truncated,
      };
    },
  };
}

test("long streamed answers retain the question and preserve turn and item boundaries", (t) => {
  const { user, append, read } = historyFixture(t);
  user("first?");
  append("turn.started", {}, "one");
  append("message.delta", { delta: "one" }, "one", "a");
  append("turn.completed", {}, "one");
  user("second?");
  append("turn.started", {}, "two");
  append("message.delta", { delta: "start" }, "two", "a");
  append("message.delta", { delta: "other" }, "two", "b");
  for (let i = 0; i < 80; i++)
    append("message.delta", { delta: "木" }, "two", "a");
  const throughSeq = append("message.delta", { delta: "!" }, "two", "b");
  append("item.completed", { text: "unrelated tool output" }, "two", "c");
  const history = read();
  assert.equal(
    history.text,
    `User: first?\nAssistant: one\nUser: second?\nAssistant: start${"木".repeat(80)}\nAssistant: other!`,
  );
  assert.equal(history.throughSeq, throughSeq);
  assert.equal(history.truncated, false);
});

test("public commentary remains visible as progress but is excluded from recent answer history", (t) => {
  const { user, append, read } = historyFixture(t);
  user("Explain the project flow");
  append("turn.started", {}, "turn-progress");
  append(
    "message.delta",
    { delta: "Looking through the entry point.", publicProgress: true },
    "turn-progress",
    "commentary",
  );
  const finalSeq = append(
    "message.delta",
    { delta: "The runner starts from main.", publicProgress: false },
    "turn-progress",
    "answer",
  );
  append("turn.completed", {}, "turn-progress");
  const history = read();
  assert.deepEqual(history.rounds[0]?.answers, [
    "The runner starts from main.",
  ]);
  assert.equal(history.throughSeq, finalSeq);
  assert.doesNotMatch(history.text, /Looking through the entry point/);
});

test("redaction cannot consume role labels or displace the latest question", (t) => {
  const { user, append, read } = historyFixture(t);
  user("a".repeat(12266) + " token=x");
  user("Q");
  assert.ok(read().text.endsWith("User: Q"));
  user("token=");
  append("turn.started", {}, "one");
  append("message.delta", { delta: "OK" }, "one");
  assert.ok(read().text.endsWith("User: token=\nAssistant: OK"));
});

test("oversized latest user message and assistant output keep complete UTF-8 code points", (t) => {
  const { user, append, read } = historyFixture(t);
  const throughSeq = user("问题" + "🌲".repeat(4096));
  const first = read();
  assert.equal(first.throughSeq, throughSeq);
  assert.match(first.text, /^User: 问题🌲+$/u);
  assert.ok(first.truncated && Buffer.byteLength(first.text) <= 12 * 1024);
  append("turn.started", {}, "long");
  append("message.delta", { delta: "回复" + "🍃".repeat(4096) }, "long");
  const pair = read();
  assert.match(pair.text, /^User: 问题🌲+\nAssistant: 回复🍃+$/u);
  assert.ok(pair.truncated && Buffer.byteLength(pair.text) <= 12 * 1024);
});

test("only the eight latest questions are retained and stale turn output is rejected", (t) => {
  const { user, append, read } = historyFixture(t);
  user("old?");
  append("turn.started", {}, "old");
  append("turn.completed", {}, "old");
  for (let i = 1; i <= 8; i++) user(`new-${i}?`);
  const history = read();
  assert.equal(history.rounds.length, 8);
  assert.equal(history.truncated, true);
  assert.doesNotMatch(history.text, /old/);
  append("message.delta", { delta: "wrong answer" }, "old");
  assert.throws(read, /persistence_invalid_message/);
});
