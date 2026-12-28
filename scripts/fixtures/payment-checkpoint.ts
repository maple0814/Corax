import assert from "node:assert/strict";
import { lstatSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { projectRoot } from "../../apps/runner/src/config/index.js";
import { fileDigest } from "../../apps/runner/src/persistence/backup.js";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import { paymentRecoveryRoot } from "./payment-recovery.js";
import { verifyHistoryAssets } from "./payment-project.js";
import { exportsAt } from "./payment-results.js";

export type PaymentLeg = "live" | "before" | "after";

// Both processes derive the only eligible path from the same isolated project.
// Compare the database and immutable V1 receipts before re-creating the fixture.
export function paymentCheckpoint(workspace: string) {
  paymentRecoveryRoot(workspace);
  const path = workspaceDatabasePath(projectRoot(), workspace);
  verifyHistoryAssets(workspace, path);
  const file = lstatSync(path);
  assert(file.size > 0 && file.size < 8 * 1024 * 1024);
  const dir = dirname(path);
  assert(!readdirSync(dir).some((n) => n.startsWith("backup-")));
  const names = exportsAt(path);
  assert.equal(names.length, 4);
  const outputs = () =>
    names
      .flatMap((name) => [name, name + ".receipt"])
      .map((name) => {
        const item = join(dir, name);
        assert(lstatSync(item).size < 32768);
        return fileDigest(item);
      });
  const digests = outputs();
  const rows = () => {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      assert.equal(
        db.prepare("PRAGMA integrity_check").get()?.integrity_check,
        "ok",
      );
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM conversation").get()?.n,
        1,
      );
      return db.prepare("SELECT * FROM event ORDER BY seq LIMIT 11").all();
    } finally {
      db.close();
    }
  };
  const events = rows();
  assert.equal(events.length, 10);
  assert.equal(events[7].type, "turn.completed");
  assert.equal(events[7].turn_id, "payment-1");
  assert.equal(events[8].type, "diagram.created");
  assert.equal(events[9].type, "diagram.reviewed");
  assert.deepEqual(JSON.parse(String(events[9].payload_json)), {
    id: JSON.parse(String(events[8].payload_json)).id,
    node: 6,
    decision: "missing",
  });
  const identity = `${file.dev}:${file.ino}:${fileDigest(path)}:${digests.join(":")}`;
  return {
    identity,
    verify() {
      verifyHistoryAssets(workspace, path);
      assert.equal(lstatSync(path).dev, file.dev);
      assert.equal(lstatSync(path).ino, file.ino);
      assert.deepEqual(rows().slice(0, events.length), events);
      assert.deepEqual(outputs(), digests);
      console.log("payment V1 retained", {
        events: events.length,
        exportsAndReceipts: digests.length,
        sameDatabase: true,
      });
    },
  };
}

export function paymentLeg(workspace: string): PaymentLeg {
  const leg = process.env.CORAX_PAYMENT_LEG;
  if (leg === "after") {
    if (
      paymentCheckpoint(workspace).identity !==
      process.env.CORAX_PAYMENT_CHECKPOINT
    )
      throw new Error("invalid_probe");
  } else if (leg !== "live" && leg !== "before")
    throw new Error("invalid_probe");
  return leg;
}
