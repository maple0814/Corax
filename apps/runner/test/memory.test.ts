import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, realpathSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryOwners, MemoryStore } from "../src/memory/store.js";
import { isMemoryCommand } from "@corax/protocol";
test("memory: explicit confirmation, provenance, conflict, scope, TTL, revoke and deletion survive restart", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-memory-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const other = join(root, "other");
  mkdirSync(other);
  const path = join(root, "m", "memory.sqlite");
  let clock = 100;
  let db = new MemoryStore(path, () => clock);
  const a = memoryOwners(root, "model", "run1"),
    b = memoryOwners(other, "model", "run2");
  const propose = {
    type: "memory.propose",
    key: "language",
    value: "Chinese",
    scope: "project",
    days: 1,
  } as const;
  for (const value of [
    "Bearer abc",
    "token=abc",
    "api_key: abc",
    "密钥：abc",
    "a".repeat(60),
  ])
    assert.throws(() => db.command({ ...propose, value }, a));
  assert(!isMemoryCommand({ ...propose, confidence: 1 }));
  const first = db.command(propose, a)[0];
  assert.equal(first.source, "user");
  assert.equal(first.confidence, 0);
  assert.deepEqual(db.context(a), []);
  assert.throws(() => db.command({ type: "memory.confirm", id: first.id }, b));
  db.command({ type: "memory.confirm", id: first.id }, a);
  db.close();
  db = new MemoryStore(path, () => clock);
  t.after(() => db.close());
  assert.equal(db.context(a, "language")[0].value, "Chinese");
  assert.deepEqual(db.context(b), []);
  const next = db.command({ ...propose, value: "English" }, a)[0];
  db.command({ type: "memory.confirm", id: next.id }, a);
  assert.equal(db.list(a).find((x) => x.id === first.id)?.state, "superseded");
  db.command({ type: "memory.revoke", id: next.id }, a);
  assert.deepEqual(db.context(a), []);
  db.command({ type: "memory.delete", id: next.id }, a);
  assert.equal(db.list(a).length, 1);
  for (const scope of ["global", "workspace", "execution"] as const) {
    const item = db.command({ ...propose, key: scope, scope }, a)[0];
    db.command({ type: "memory.confirm", id: item.id }, a);
  }
  assert.equal(db.context(b).length, 1);
  assert.equal(db.context({ ...a, execution: "other" }).length, 2);
  assert.throws(() =>
    db.command({ type: "memory.extract", sessionId: "s" }, a),
  );
  const proof = db.command({ type: "memory.extract", sessionId: "s" }, a, {
    eventId: "ev",
    runId: "run1",
    stepId: "check",
    file: "a.txt",
    sha256: "0".repeat(64),
  })[0];
  assert.equal(proof.provenance, "run1:check:ev");
  assert.equal(
    db.list({ ...a, run: "other" }).some((x) => x.id === proof.id),
    false,
  );
  clock += 86400000;
  assert.deepEqual(db.context(a), []);
  assert.throws(() => db.command({ type: "memory.confirm", id: proof.id }, a));
});
