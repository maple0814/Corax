import assert from "node:assert/strict";
import test from "node:test";
import { CodexAppServer } from "../src/codex/app-server.js";
import { candidate } from "../src/codex/candidate.js";

test("an unacknowledged stop never kills the shared server, accepts late output or interrupts a sibling", async () => {
  const server = new CodexAppServer({ cwd: process.cwd(), env: {} });
  let shutdowns = 0;
  const stops: string[] = [];
  server.stop = async () => {
    shutdowns++;
    return true;
  };
  server.startTurn = async (thread) => ({ id: `turn-${thread}`, raw: {} });
  server.interruptTurn = async (thread, turn) => {
    stops.push(`${thread}/${turn}`);
  };
  const control = new AbortController();
  const first = candidate(server, "a", "mock", "first", control.signal);
  const second = candidate(
    server,
    "b",
    "mock",
    "second",
    new AbortController().signal,
  );
  control.abort();
  await assert.rejects(first, /executor_unknown/);
  assert.deepEqual(stops, ["a/turn-a"]);
  assert.equal(shutdowns, 0);
  for (const threadId of ["a", "b"]) {
    const turnId = `turn-${threadId}`;
    server.emit("notification", {
      method: "item/completed",
      params: {
        threadId,
        turnId,
        item: { type: "agentMessage", text: threadId },
      },
    });
    server.emit("notification", {
      method: "turn/completed",
      params: { threadId, turn: { id: turnId, status: "completed" } },
    });
  }
  assert.equal(await second, "b");
  assert.equal(server.listenerCount("notification"), 0);
  assert.equal(server.listenerCount("exit"), 0);
});

test("a late terminal and output on the same native thread cannot settle a retry", async () => {
  const server = new CodexAppServer({ cwd: process.cwd(), env: {} });
  let attempts = 0;
  server.startTurn = async () => ({ id: "attempt-" + ++attempts, raw: {} });
  function emit(turnId: string, text: string) {
    server.emit("notification", {
      method: "item/completed",
      params: {
        threadId: "main",
        turnId,
        item: { type: "agentMessage", text },
      },
    });
    server.emit("notification", {
      method: "turn/completed",
      params: { threadId: "main", turn: { id: turnId, status: "completed" } },
    });
  }
  server.interruptTurn = async (threadId, id) => {
    server.emit("notification", {
      method: "turn/completed",
      params: { threadId, turn: { id, status: "interrupted" } },
    });
  };
  const control = new AbortController();
  const first = candidate(server, "main", "mock", "first", control.signal);
  control.abort();
  await assert.rejects(first, /executor_interrupted/);
  const next = candidate(
    server,
    "main",
    "mock",
    "retry",
    new AbortController().signal,
  );
  emit("attempt-1", "late-before-bind");
  await Promise.resolve();
  emit("attempt-1", "late-after-bind");
  assert.equal(server.listenerCount("notification"), 1);
  emit("attempt-2", "current");
  assert.equal(await next, "current");
  assert.equal(attempts, 2);
  assert.equal(server.listenerCount("notification"), 0);
});
