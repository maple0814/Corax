import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";

function activeSnapshot(db: DatabaseSync) {
  const rows = (sql: string) => db.prepare(sql).all();
  return {
    events: rows("SELECT * FROM event ORDER BY seq"),
    receipts: rows("SELECT * FROM turn_receipt ORDER BY message_id"),
    bindings: rows("SELECT * FROM agent_binding ORDER BY generation"),
    turns: rows("SELECT * FROM turn ORDER BY started_at"),
    groups: rows("SELECT * FROM conversation"),
    threads: rows("SELECT * FROM thread"),
  };
}
type State = ReturnType<typeof activeSnapshot>;
export function verifyActiveRecovery(
  before: State,
  after: State,
  unconfirmed: boolean,
) {
  for (const key of ["groups", "threads"] as const) {
    assert.deepEqual(
      before[key].map((r) => r.status),
      [unconfirmed ? "starting" : "running"],
    );
    assert.deepEqual(
      after[key].map((r) => r.status),
      ["interrupted"],
    );
  }
  if (unconfirmed) {
    assert.deepEqual(before.turns, []);
    assert.deepEqual(after.turns, []);
  } else {
    assert.deepEqual(
      before.turns.map((t) => t.status),
      ["running"],
    );
    assert.deepEqual(
      after.turns.map((t) => t.status),
      ["interrupted"],
    );
    assert.equal(before.turns[0].turn_id, after.turns[0].turn_id);
    assert.equal(before.turns[0].ended_at, null);
    assert(after.turns[0].ended_at);
  }
  assert.deepEqual(
    before.bindings.map((b) => b.state),
    ["active"],
  );
  assert.deepEqual(
    after.bindings.map((b) => ({ ...b })),
    [{ ...before.bindings[0], state: "detached" }],
  );
  assert.deepEqual(after.receipts, before.receipts);
  assert.deepEqual(
    after.receipts.map((r) => [r.message_id, r.turn_id]),
    [
      ["carrier:1", after.bindings[0].native_id],
      ["send:first-send", unconfirmed ? null : after.turns[0].turn_id],
    ],
  );
  assert.deepEqual(after.events.slice(0, -1), before.events);
  assert.equal(after.events.at(-1)?.type, "session.status");
}

export function verifyActiveContinuation(final: State, unconfirmed: boolean) {
  assert.deepEqual(
    final.bindings.map((b) => [b.generation, b.persistence]),
    [
      [1, "persistent"],
      [2, "persistent"],
    ],
  );
  assert.equal(new Set(final.bindings.map((b) => b.native_id)).size, 2);
  assert.equal(final.bindings[0].state, "detached");
  assert.deepEqual(
    final.turns.map((t) => t.status),
    unconfirmed ? ["completed"] : ["interrupted", "completed"],
  );
  assert(final.turns.every((t) => t.ended_at !== null));
  assert.deepEqual(
    final.receipts.map((r) => [r.message_id, r.turn_id]),
    [
      ["carrier:1", final.bindings[0].native_id],
      ["carrier:2", final.bindings[1].native_id],
      ["send:continue-send", final.turns.at(-1)!.turn_id],
      ["send:first-send", unconfirmed ? null : final.turns[0].turn_id],
    ],
  );
}

export function restartSnapshot(workspace: string, active: boolean) {
  const db = new DatabaseSync(workspaceDatabasePath(workspace), {
    readOnly: true,
  });
  try {
    return {
      history: active ? activeSnapshot(db) : undefined,
      owners: db
        .prepare(
          "SELECT instance_id,runner_pid,status,identity_json,exited_at FROM runner_process ORDER BY instance_id",
        )
        .all(),
      counts: ["conversation", "thread", "turn", "event"].map(
        (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n,
      ),
    };
  } finally {
    db.close();
  }
}
