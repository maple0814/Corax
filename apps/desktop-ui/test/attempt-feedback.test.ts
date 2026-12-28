import assert from "node:assert/strict";
import test from "node:test";
import type {
  AttemptCommand,
  CoraxCommandResultEnvelope,
} from "@corax/protocol";
import { AttemptFeedback } from "../src/features/workbench/attempt-feedback.js";
import { runStopTarget } from "../src/features/workbench/run-stop.js";
import { retryFixture } from "./workflow-retry-fixture.js";

const client = { workspace: "/fixture", instanceId: "runner" };
const initial = retryFixture(5);
const target = runStopTarget(client, initial)!;
const command: AttemptCommand = {
  ...target.command,
  type: "attempt.retry",
  runId: "run",
  stepId: "a",
  attempt: 1,
};
const ok = {
  version: 1,
  kind: "result",
  requestId: "request",
  ok: true,
  sessionId: "s",
} as const;
const refused = {
  ...ok,
  ok: false,
  error: { code: "run_refused", message: "refused" },
};
const noop = () => {};
const online = () => true;
const key = "run:a:1";
function delayed() {
  let reply!: (result: CoraxCommandResultEnvelope) => void;
  const receipt = new Promise<CoraxCommandResultEnvelope>((resolve) => {
    reply = resolve;
  });
  return { issue: () => receipt, reply };
}

test("lost step response stays locked after reconnect while its sibling still accepts a command", async () => {
  const ledger = new AttemptFeedback();
  ledger.retain(target, initial, true);
  const pending = delayed();
  const first = ledger.send(
    target,
    initial,
    command,
    pending.issue,
    online,
    noop,
  );
  assert.equal(ledger.snapshot(target)?.get(key), "sending");
  ledger.retain(target, initial, false);
  ledger.retain(target, initial, true);
  pending.reply(refused);
  await first;
  assert.equal(ledger.snapshot(target)?.get(key), "unknown");
  const issued: AttemptCommand[] = [];
  const send = (cmd: AttemptCommand) =>
    ledger.send(
      target,
      initial,
      cmd,
      async (c) => {
        issued.push(c);
        return ok;
      },
      online,
      noop,
    );
  await send(command);
  await send({ ...command, type: "attempt.stop" });
  const other = { ...command, stepId: "b" };
  assert(await send(other));
  await send({ ...other, type: "attempt.stop" });
  assert.deepEqual(issued, [other]);
  assert.equal(ledger.snapshot(target)?.get("run:b:1"), "accepted");
});

test("committed step facts outrank delayed receipts and the last bound attempt only accepts stop", async () => {
  const ledger = new AttemptFeedback();
  ledger.retain(target, initial, true);
  const pending = delayed();
  const prior = ledger.send(
    target,
    initial,
    command,
    pending.issue,
    online,
    noop,
  );
  const issued: AttemptCommand[] = [];
  for (const count of [6, 7, 8, 9]) {
    const view = retryFixture(count);
    ledger.retain(target, view, true);
    assert(!ledger.snapshot(target));
    for (const candidate of [
      command,
      { ...command, attempt: 2 },
      { ...command, attempt: 2, type: "attempt.stop" as const },
    ])
      await ledger.send(
        target,
        view,
        candidate,
        async (cmd) => {
          issued.push(cmd);
          return ok;
        },
        online,
        noop,
      );
    assert.equal(issued.length, count === 9 ? 1 : 0);
  }
  pending.reply(refused);
  await prior;
  assert.deepEqual(issued, [{ ...command, attempt: 2, type: "attempt.stop" }]);
  assert.equal(ledger.snapshot(target)?.get("run:a:2"), "accepted");
  ledger.retain(undefined, retryFixture(), true);
  assert(!ledger.snapshot(target));
});

test("a refusal only enables a fresh action for that attempt without invalidating a sibling", async () => {
  const ledger = new AttemptFeedback();
  ledger.retain(target, initial, true);
  const other = { ...command, stepId: "b" };
  const original = ledger.guard(target);
  const pending = delayed();
  const first = ledger.send(
    target,
    initial,
    command,
    pending.issue,
    online,
    noop,
  );
  const waiting = ledger.guard(target);
  assert(!original(command));
  pending.reply(refused);
  await first;
  assert(!original(command));
  assert(!waiting(command));
  assert(original(other) && waiting(other));
  const retry = ledger.guard(target);
  assert(retry(command));
  assert(
    await ledger.send(target, initial, command, async () => ok, online, noop),
  );
  assert(!retry(command));
  assert(retry(other));
});

test("an ambiguous step receipt cannot authorize another request or cross a workspace", async () => {
  for (const result of [
    { ...ok, sessionId: "other" },
    { ...refused, threadId: "other" },
    { ...ok, error: refused.error },
    { ...refused, error: { code: "command_failed", message: "failed" } },
  ]) {
    const ledger = new AttemptFeedback();
    ledger.retain(target, initial, true);
    let calls = 0;
    const issue = async () => {
      calls++;
      return result;
    };
    await ledger.send(target, initial, command, issue, online, noop);
    assert.equal(ledger.snapshot(target)?.get(key), "unknown");
    await ledger.send(target, initial, command, issue, online, noop);
    const next = runStopTarget({ ...client, workspace: "other" }, initial)!;
    ledger.retain(next, initial, true);
    assert(!ledger.snapshot(next));
    await ledger.send(target, initial, command, issue, online, noop);
    assert.equal(calls, 1);
  }
});
