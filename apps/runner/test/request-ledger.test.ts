import assert from "node:assert/strict";
import test from "node:test";
import {
  RequestLedger,
  RequestLedgerError,
} from "../src/server/request-ledger.js";

test("concurrent retries with a matching fingerprint share one execution and result", async () => {
  const ledger = new RequestLedger<{ value: number }>({
    capacity: 2,
    ttlMs: 1_000,
  });
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let executions = 0;
  const first = ledger.acquire("request-1", "command-a", async () => {
    executions += 1;
    await gate;
    return { value: 7 };
  });
  const retry = ledger.acquire("request-1", "command-a", async () => {
    executions += 1;
    return { value: 8 };
  });

  assert.equal(first.replayed, false);
  assert.equal(retry.replayed, true);
  assert.equal(first.promise, retry.promise);
  release();
  assert.deepEqual(await Promise.all([first.promise, retry.promise]), [
    { value: 7 },
    { value: 7 },
  ]);
  assert.equal(executions, 1);
});

test("a requestId cannot be reused for a different command fingerprint", async () => {
  const ledger = new RequestLedger<number>({ capacity: 2, ttlMs: 1_000 });
  ledger.acquire("request-1", "command-a", async () => 1);

  assert.throws(
    () => ledger.acquire("request-1", "command-b", async () => 2),
    (error: unknown) =>
      error instanceof RequestLedgerError &&
      error.code === "request_id_conflict",
  );
});

test("the ledger fails closed at capacity and prunes only expired results", async () => {
  let now = 1_000;
  const ledger = new RequestLedger<number>({
    capacity: 1,
    ttlMs: 100,
    now: () => now,
  });
  const pending = ledger.acquire("request-1", "command-a", async () => 1);
  await pending.promise;
  assert.throws(
    () => ledger.acquire("request-2", "command-b", async () => 2),
    (error: unknown) =>
      error instanceof RequestLedgerError &&
      error.code === "request_ledger_full",
  );
  now += 100;
  const afterExpiry = ledger.acquire("request-2", "command-b", async () => 2);
  assert.equal(await afterExpiry.promise, 2);
  assert.equal(ledger.size, 1);
});
