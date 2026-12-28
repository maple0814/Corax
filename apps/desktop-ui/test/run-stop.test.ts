import test from "node:test";
import assert from "node:assert/strict";
import type { CoraxCommandResultEnvelope } from "@corax/protocol";
import { retryFixture } from "./workflow-retry-fixture.js";
import {
  cancellableRun,
  controllableStep,
} from "../src/features/workbench/run-controls.js";
import { RunStop, runStopTarget } from "../src/features/workbench/run-stop.js";

const c = retryFixture(5);
const client = { workspace: "/fixture", instanceId: "runner" };
const target = runStopTarget(client, c)!;
const reply = {
  version: 1,
  kind: "result",
  requestId: "req",
  ok: true,
  sessionId: "s",
} as const;
const refused = {
  ...reply,
  ok: false,
  error: { code: "run_refused", message: "refused" },
};
function deferred() {
  let resolve!: (result: CoraxCommandResultEnvelope) => void;
  const promise = new Promise<CoraxCommandResultEnvelope>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const noop = () => {};

test("whole run stop locks both controls immediately, through later steps and reconnect, until terminal", async () => {
  const ledger = new RunStop();
  ledger.retain(target, true);
  const pending = deferred();
  const sent: unknown[] = [];
  const send = () =>
    ledger.request(
      target,
      (command) => {
        sent.push(command);
        return pending.promise;
      },
      () => true,
      noop,
    );
  const first = send();
  await send();
  assert.equal(ledger.status(target), "sending");
  const waiting = { ...c, runStop: ledger.status(target) };
  assert(!cancellableRun(waiting));
  assert(!controllableStep(waiting, c.instances![1]));
  pending.resolve(reply);
  await first;
  const next = runStopTarget(client, retryFixture(9))!;
  ledger.retain(next, false);
  ledger.retain(next, true);
  assert.equal(ledger.status(next), "accepted");
  await send();
  assert.deepEqual(sent, [
    {
      type: "run.cancel",
      sessionId: "s",
      revisionId: "rev",
      hash: "1".repeat(64),
    },
  ]);
  ledger.retain(runStopTarget(client, retryFixture()), true);
  assert.equal(ledger.status(target), undefined);
  await send();
  assert.equal(sent.length, 1);
});

test("only an explicit scoped refusal permits a new request; a lost, foreign or conflicting receipt never unlocks it", async () => {
  for (const result of [
    refused,
    undefined,
    { ...reply, sessionId: undefined },
    { ...reply, threadId: "other" },
    { ...refused, sessionId: "other" },
    { ...reply, error: refused.error },
    { ...refused, error: { code: "command_failed", message: "error" } },
  ]) {
    const ledger = new RunStop();
    ledger.retain(target, true);
    let calls = 0;
    const send = () =>
      ledger.request(
        target,
        async () => {
          calls++;
          if (!result) throw Error("disconnect");
          return result;
        },
        () => true,
        noop,
      );
    await send();
    assert.equal(
      ledger.status(target),
      result === refused ? "refused" : "unknown",
    );
    const view = { ...c, runStop: ledger.status(target) };
    assert.equal(!!cancellableRun(view), result === refused);
    assert.equal(!!controllableStep(view, c.instances![1]), result === refused);
    await send();
    assert.equal(calls, result === refused ? 2 : 1);
  }
});

test("stale stop receipts cannot release a lock after reconnect or target replacement", async () => {
  const ledger = new RunStop();
  ledger.retain(target, true);
  const pending = deferred();
  const sending = ledger.request(
    target,
    () => pending.promise,
    () => true,
    noop,
  );
  ledger.retain(target, false);
  ledger.retain(target, true);
  pending.resolve(refused);
  await sending;
  assert.equal(ledger.status(target), "unknown");
  for (const next of [
    runStopTarget({ ...client, instanceId: "other" }, c),
    runStopTarget({ ...client, workspace: "other" }, c),
    runStopTarget(client, { ...c, threadId: "other" }),
    runStopTarget(client, {
      ...c,
      activeRun: { ...c.activeRun!, runId: "other" },
    }),
  ]) {
    assert(next);
    const previous = ledger.guard(target);
    const nextGuard = ledger.guard(next);
    ledger.retain(next, true);
    assert(nextGuard());
    assert(!previous());
    assert(!ledger.status(next));
    await ledger.request(
      target,
      async () => {
        throw Error("stale");
      },
      () => true,
      () => assert.fail("stale"),
    );
    const late = deferred();
    const old = ledger.request(
      next,
      () => late.promise,
      () => true,
      noop,
    );
    ledger.retain(target, true);
    await ledger.request(
      target,
      async () => reply,
      () => true,
      noop,
    );
    late.resolve(refused);
    await old;
    assert.equal(ledger.status(target), "accepted");
  }
  assert(!runStopTarget(client, { ...c, historyReadOnly: true }));
  assert(!runStopTarget(client, { ...c, runGaps: ["rev"] }));
  assert(
    !runStopTarget(client, {
      ...c,
      activeRun: { ...c.activeRun!, hash: "0".repeat(64) },
    }),
  );
});
