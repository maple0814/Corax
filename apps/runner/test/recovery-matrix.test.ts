import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { harness, seed, database } from "./fixtures/recovery-matrix.js";
for (const legacy of [false, true])
  test(
    legacy
      ? "01-D: migrated temporary thread requires confirmation and preserves approval history"
      : "01-D: rejected and unknown recoveries cannot rebuild until confirmed invalidation",
    async (t) => {
      const h = harness(t);
      const { sessionId, threadId, events, reply, replay } = await seed(h);
      const original = database(h.file);
      assert.equal(original.approvals.length, 1);
      assert.equal(original.approvals[0].decision, "decline");
      if (legacy) {
        const db = new DatabaseSync(h.file);
        try {
          db.exec(
            "DROP TABLE turn_receipt; DROP TABLE agent_binding; ALTER TABLE conversation DROP COLUMN title_origin; ALTER TABLE conversation DROP COLUMN title; DELETE FROM schema_migrations WHERE version >= 3",
          );
        } finally {
          db.close();
        }
      }
      const { send } = await h.launch();
      const open = { type: "session.open", sessionId } as const;
      const preview = { type: "history.preview", sessionId } as const;
      const next = {
        type: "turn.send",
        sessionId,
        messageId: "second",
        text: "continue here",
      } as const;
      assert.equal(
        (await send(open)).continuation,
        legacy ? "rebuild" : "resume",
      );
      assert.deepEqual((await send(replay)).events, events);
      assert.equal(h.calls.length, 0);
      if (!legacy) {
        for (const [fault, code] of [
          ["busy", "native_busy"],
          ["lost", "native_unknown"],
          ["wrong-id", "session_scope_mismatch"],
          ["wrong-cwd", "session_scope_mismatch"],
        ] as const) {
          h.setFault(fault);
          const from: number = h.calls.length;
          assert.equal((await send(next)).error?.code, code);
          assert.deepEqual(
            h.calls.slice(from),
            fault === "busy"
              ? ["thread/list"]
              : ["thread/list", "thread/read", "thread/resume"],
          );
          assert.equal((await send(preview)).error?.code, "binding_changed");
          assert.equal((await send(open)).continuation, "resume");
          assert.deepEqual((await send(replay)).events, events);
          assert.equal(h.agent.threadStarts, 1);
          assert.equal(h.agent.turnStarts, 1);
        }
        h.setFault("invalid");
        assert.equal((await send(next)).error?.code, "native_invalid");
      }
      assert.equal((await send(open)).continuation, "rebuild");
      assert.equal((await send(next)).error?.code, "rebuild_required");
      const { rebuild } = await send(preview);
      assert(rebuild);
      assert.equal(rebuild.summary, "User: prior public");
      const confirm = {
        type: "history.rebuild",
        sessionId,
        digest: rebuild.digest,
      } as const;
      assert.equal(
        (await send({ ...confirm, digest: "0".repeat(64) })).error?.code,
        "binding_changed",
      );
      assert.equal(h.agent.threadStarts, 1);
      assert.equal(h.agent.turnStarts, 1);
      const result = await send(confirm);
      assert.equal(result.sessionId, sessionId);
      assert.equal(result.threadId, threadId);
      assert.equal((await send(confirm)).error?.code, "binding_changed");
      assert.equal(h.agent.threadStarts, 2);
      assert.equal(h.agent.turnStarts, 1);
      assert.equal((await send(reply)).ok, false);
      const nextTurn = await send(next);
      assert.equal(nextTurn.turnId, "turn-2");
      assert.equal((await send(reply)).ok, false);
      h.agent.emitNotification("turn/completed", {
        threadId: "thread-2",
        turn: { id: "turn-2", status: "completed" },
      });
      const later = await h.launch();
      const final = await later.send(replay);
      assert(final.events && final.replayComplete);
      assert.deepEqual(final.events.slice(0, events.length), events);
      const added = final.events.slice(events.length);
      assert.equal(added[0].payload.reason, "history_rebuilt");
      assert.equal(added[0].payload.generation, 2);
      assert.equal(added[0].payload.nativeId, "thread-2");
      assert.equal(added.filter((e) => e.type === "turn.started").length, 1);
      assert.equal(added.at(-1)?.type, "turn.completed");
      assert(!added.some((e) => e.type.startsWith("approval.")));
      assert.equal((await later.send(open)).continuation, "resume");
      assert.equal((await later.send(reply)).ok, false);
      assert.deepEqual(h.agent.serverResponses, [
        { id: 17, result: { decision: "decline" } },
      ]);
      assert.equal(h.agent.threadStarts, 2);
      assert.equal(h.agent.turnStarts, 2);
      const after = database(h.file);
      assert.equal(after.groups, 1);
      assert.deepEqual(after.approvals, original.approvals);
      assert.deepEqual(after.bindings, [
        {
          generation: 1,
          native_id: threadId,
          state: "invalid",
          persistence: legacy ? "legacy" : "persistent",
        },
        {
          generation: 2,
          native_id: "thread-2",
          state: "detached",
          persistence: "persistent",
        },
      ]);
      assert.deepEqual(readdirSync(h.cwd), [".corax"]);
    },
  );
