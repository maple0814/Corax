import assert from "node:assert/strict";
import test from "node:test";
import { CodexAppServer } from "../src/codex/app-server.js";
import { candidate } from "../src/codex/candidate.js";
import { stepFailure } from "../src/orchestration/step-failure.js";

const error = {
  codexErrorInfo: { unauthorized: { message: "PRIVATE" } },
  message: "PRIVATE",
};
function setup() {
  const server = new CodexAppServer({ cwd: process.cwd(), env: {} });
  const control = new AbortController();
  server.startTurn = async () => ({ id: "accepted", raw: {} });
  const send = (
    status: string,
    aliases: Record<string, unknown> = {},
    items: unknown[] = [],
  ) =>
    server.emit("notification", {
      method: "turn/completed",
      params: {
        threadId: "own",
        turn: { id: "accepted", status, error, items },
        ...aliases,
      },
    });
  let interrupts = 0;
  server.interruptTurn = async () => {
    interrupts++;
    send("failed");
  };
  const promise = candidate(server, "own", "mock", "test", control.signal);
  const item = (message: unknown, aliases: Record<string, unknown> = {}) =>
    server.emit("notification", {
      method: "item/completed",
      params: {
        threadId: "own",
        turnId: "accepted",
        item: message,
        ...aliases,
      },
    });
  return { server, send, item, control, promise, interrupts: () => interrupts };
}

const legacy = { type: "agentMessage", text: "result" };
const final = { ...legacy, id: "answer", phase: "final_answer" };
const progress = { ...legacy, id: "p", phase: "commentary", text: "PRIVATE" };
const partial = { ...progress, id: "q", phase: "partial_answer" };

test("a different root cannot contribute text or settle a candidate before or after binding", async () => {
  const { item, send, promise, server, interrupts } = setup();
  const other = { id: "accepted", rootTurnId: "old" };
  for (let i = 0; i < 129; i++) {
    item(final, { turn: { id: "old", rootTurnId: "old" } });
    item(final, { itemId: "other" });
    send("completed", { thread: { id: "different" } });
  }
  item({ ...final, text: "wrong" }, { turn: other });
  send("failed", { turn: { ...other, status: "failed" } });
  await Promise.resolve();
  send("completed", { turn: { ...other, status: "completed" } });
  item({ type: "commandExecution" }, { turn: { ...other, rootTurnId: 5 } });
  assert.equal(server.listenerCount("notification"), 1);
  item(final);
  send("completed", {
    turn: { id: "accepted", rootTurnId: "accepted", status: "completed" },
  });
  assert.equal(await promise, "result");
  assert.equal(interrupts(), 0);
  assert.deepEqual(server.eventNames(), []);
});

test("a complete candidate survives early delivery, identical duplicates and unrelated turns", async () => {
  const { item, send, promise, server } = setup();
  item(progress);
  item(partial);
  item(final);
  await Promise.resolve();
  item(final);
  item(progress, { turnId: "previous" });
  item(progress, { threadId: "another" });
  item(progress, { itemId: "another" });
  send("completed", {}, [{ type: "reasoning" }, progress, partial, final]);
  item({ ...final, text: "late" });
  assert.equal(await promise, "result");
  assert.deepEqual(server.eventNames(), []);
});

test("single legacy answers and explicit finals work without a terminal snapshot", async () => {
  for (const answer of [legacy, { ...legacy, id: "a", phase: null }, final]) {
    const { item, send, promise } = setup();
    item(answer);
    send("completed");
    assert.equal(await promise, "result");
  }
});

for (const [name, messages, snapshot, expected] of [
  ["snapshot without delivery", [], [final], "executor_empty"],
  ["only partial", [partial], [], "executor_empty"],
  ["unknown phase", [{ ...final, phase: "other" }], [], "invalid_output"],
  ["malformed ID", [{ ...final, id: "bad id" }], [], "invalid_output"],
  [
    "over limit",
    [legacy, { ...legacy, text: "a".repeat(65537) }],
    [],
    "invalid_output",
  ],
  [
    "reused progress ID",
    [progress, { ...final, id: "p" }],
    [],
    "invalid_output",
  ],
  ["ambiguous untagged answer", [progress, legacy], [], "invalid_output"],
  ["duplicate without ID", [legacy, legacy], [], "invalid_output"],
  ["late partial", [final, partial], [], "invalid_output"],
  ["another final", [final, { ...final, id: "other" }], [], "invalid_output"],
  [
    "changed snapshot ID",
    [final],
    [{ ...final, id: "other" }],
    "invalid_output",
  ],
  [
    "changed snapshot phase",
    [final],
    [{ ...final, phase: null }],
    "invalid_output",
  ],
  ["snapshot without final", [final], [progress], "invalid_output"],
] as const) {
  test(`candidate rejects ${name} without exposing message contents`, async () => {
    const { item, send, promise, server, interrupts } = setup();
    for (const message of messages) item(message);
    send("completed", {}, [...snapshot]);
    await assert.rejects(
      promise,
      (e) => e instanceof Error && e.message === expected,
    );
    assert.equal(interrupts(), 0);
    assert.deepEqual(server.eventNames(), []);
  });
}

test("only a matching failed terminal can provide a diagnosis; aliases, later messages and look-alike errors cannot", async () => {
  const { server, send, promise } = setup();
  await Promise.resolve();
  send("failed", { turnId: "other" });
  send("failed", { thread: { id: "other" } });
  send("failed", { item: { id: "x" }, itemId: "y" });
  assert.equal(server.listenerCount("notification"), 1);
  send("failed");
  send("completed");
  await assert.rejects(promise, (e) => {
    assert(e instanceof Error);
    assert.equal(e.message, "executor_failed");
    assert.equal(stepFailure(e, true), "executor_codex_auth");
    assert.equal(stepFailure(e, false), "executor_failed");
    assert.doesNotMatch(JSON.stringify(e), /PRIVATE|unauthorized/);
    return true;
  });
  assert.equal(
    stepFailure(new Error("executor_codex_auth"), true),
    "step_failed",
  );
  assert.equal(
    stepFailure({ code: "executor_codex_auth" }, true),
    "step_failed",
  );
  assert.deepEqual(server.eventNames(), []);
});

for (const [scenario, expected] of [
  ["aborted", "executor_interrupted"],
  ["interrupted", "executor_interrupted"],
  ["tool", "executor_tool"],
  ["completed", "executor_empty"],
  ["unknown", "executor_failed"],
] as const) {
  test(`a tagged error cannot override ${scenario} or impersonate a failed terminal`, async () => {
    const { server, send, control, promise, interrupts } = setup();
    await Promise.resolve();
    if (scenario === "aborted") control.abort();
    else if (scenario === "tool")
      send("failed", {}, [{ type: "commandExecution" }]);
    else send(scenario);
    await assert.rejects(promise, (e) => stepFailure(e, true) === expected);
    assert.equal(interrupts(), scenario === "aborted" ? 1 : 0);
    assert.deepEqual(server.eventNames(), []);
  });
}
