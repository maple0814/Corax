import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./fixtures/continuity.js";
import { DatabaseSync } from "node:sqlite";
import { NativeFailure } from "../src/codex/native-history.js";
import { CodexRpcError } from "../src/codex/rpc.js";
for (const mode of [
  "rejected",
  "auth",
  "lost",
  "commit",
  "wrong_method",
  "invalid_id",
  "changed_instance",
  "lost_history",
  "changed_head",
  "stale_rejection",
  "stale_auth",
  "success",
] as const)
  test(
    "confirmed rebuild is atomic and never retries an uncertain start: " + mode,
    async (t) => {
      const f = setup();
      t.after(f.cleanup);
      let r = f.launch();
      t.after(() => r.close());
      const { sessionId, threadId } = await r.send({ type: "session.create" });
      assert(sessionId && threadId);
      const first = await r.send({
        type: "turn.send",
        sessionId,
        messageId: "old",
        text: "previous marker",
      });
      assert(first.turnId);
      r.finish(threadId, first.turnId);
      r.close();
      r = f.launch();
      f.agent.history.resume = async () => {
        throw new NativeFailure("native_invalid");
      };
      assert.equal(
        (
          await r.send({
            type: "turn.send",
            sessionId,
            messageId: "next",
            text: "new",
          })
        ).error?.code,
        "native_invalid",
      );
      assert.equal(f.agent.turnStarts, 1);
      const preview = { type: "history.preview", sessionId } as const;
      const { rebuild } = await r.send(preview);
      assert(rebuild);
      const request = {
        type: "history.rebuild",
        sessionId,
        digest: rebuild.digest,
      } as const;
      const before = r.store.listEvents(sessionId, 0).events;
      const history = f.agent.history;
      const start = f.agent.startThread.bind(f.agent);
      let calls = 0;
      f.agent.startThread = async () => {
        calls++;
        if (calls === 1) {
          if (mode === "rejected" || mode === "auth")
            throw new CodexRpcError(
              "thread/start",
              mode === "auth" ? 401 : -32602,
              "no",
            );
          if (mode === "wrong_method")
            throw new CodexRpcError("thread/read", -32602, "no");
          if (mode === "invalid_id") return { id: "bad id", raw: {} };
          if (mode === "changed_instance")
            f.agent.providerInstanceId = "codex:other";
          if (mode === "lost_history" || mode === "stale_auth")
            Object.defineProperty(f.agent, "history", {
              value: undefined,
              configurable: true,
            });
          if (mode === "changed_head") {
            const db = new DatabaseSync(r.store.path);
            try {
              assert.equal(
                db
                  .prepare(
                    "UPDATE agent_binding SET head=? WHERE conversation_id=? AND generation=1",
                  )
                  .run("other-head", sessionId).changes,
                1,
              );
            } finally {
              db.close();
            }
          }
          if (mode === "stale_rejection") {
            f.agent.providerInstanceId = "codex:other";
            throw new CodexRpcError("thread/start", -32602, "no");
          }
          if (mode === "stale_auth")
            throw new CodexRpcError("thread/start", 401, "no");
          if (mode === "lost") {
            await start();
            throw new Error("connection lost");
          }
        }
        return start();
      };
      if (mode === "commit") {
        const db = new DatabaseSync(r.store.path);
        try {
          db.exec(
            "CREATE TRIGGER stop_snapshot BEFORE UPDATE ON snapshot BEGIN SELECT RAISE(ABORT,'snapshot_unavailable'); END;",
          );
        } finally {
          db.close();
        }
      }
      const result = await r.send(request);
      f.agent.providerInstanceId = "codex:test";
      Object.defineProperty(f.agent, "history", {
        value: history,
        configurable: true,
        writable: true,
      });
      assert.equal(calls, 1);
      assert.equal(f.agent.turnStarts, 1);
      const rejected = mode === "rejected" || mode === "auth";
      if (mode !== "success") {
        assert.equal(
          result.error?.code,
          rejected
            ? mode === "auth"
              ? "codex_auth_required"
              : "rebuild_rejected"
            : "rebuild_uncertain",
        );
        assert.deepEqual(r.store.listEvents(sessionId, 0).events, before);
        assert.equal(r.store.bindings.latest(sessionId)?.generation, 1);
        assert.equal(
          r.store.bindings.receipt(sessionId, "rebuild:1", rebuild.digest)
            ?.error,
          rejected ? undefined : "turn_state_unknown",
        );
        const opened = await r.send({ type: "session.open", sessionId });
        assert.equal(opened.readOnly, true);
        assert.equal(opened.continuation, rejected ? "rebuild" : "replay");
        assert.equal(opened.rebuildPending, rejected ? undefined : true);
      } else assert(result.ok);
      if (mode === "commit") {
        const db = new DatabaseSync(r.store.path);
        try {
          db.exec("DROP TRIGGER stop_snapshot");
        } finally {
          db.close();
        }
      }
      for (let i = 0; i < 2; i++) {
        r.close();
        r = f.launch();
        const opened = await r.send({ type: "session.open", sessionId });
        const pending = !rejected && mode !== "success";
        assert.equal(opened.sessionId, sessionId);
        assert.equal(opened.threadId, threadId);
        assert.equal(opened.rebuildPending, pending ? true : undefined);
        assert.equal(
          opened.nativePersistence,
          pending ? undefined : "persistent",
        );
        assert.equal(
          opened.continuation,
          pending ? "replay" : rejected && i === 0 ? "rebuild" : "resume",
        );
        if (pending) {
          assert.equal(opened.readOnly, true);
          const replay = await r.send({
            type: "session.replay",
            sessionId,
            lastSeq: 0,
          });
          assert.deepEqual(replay.events, before);
          assert.equal(replay.rebuildPending, undefined);
          f.agent.providerInstanceId = "codex:other";
          const switched = await r.send({ type: "session.open", sessionId });
          assert.equal(switched.continuation, "replay");
          assert.equal(switched.rebuildPending, true);
          f.agent.providerInstanceId = "codex:test";
        }
        if (rejected && i === 0) {
          assert.deepEqual((await r.send(preview)).rebuild, rebuild);
          assert((await r.send(request)).ok);
        }
        if (rejected || mode === "success") {
          const current = r.store.bindings.latest(sessionId);
          assert.equal(current?.generation, 2);
          assert.equal(
            r.store.bindings.receipt(sessionId, "rebuild:1", rebuild.digest)
              ?.turnId,
            current?.nativeId,
          );
          const events: import("@corax/protocol").CoraxEvent[] =
            r.store.listEvents(sessionId, 0).events;
          assert.deepEqual(events.slice(0, before.length), before);
          assert.equal(
            events.filter((e) => e.payload.reason === "history_rebuilt").length,
            1,
          );
          assert.equal(events.at(-1)?.payload.nativeId, current?.nativeId);
          assert.equal((await r.send(request)).error?.code, "binding_changed");
        } else {
          assert.equal(
            (await r.send(preview)).error?.code,
            "rebuild_uncertain",
          );
          assert.equal(
            (await r.send(request)).error?.code,
            "rebuild_uncertain",
          );
          assert.equal(
            (await r.send({ type: "turn.send", sessionId, text: "again" }))
              .error?.code,
            "rebuild_required",
          );
          assert.deepEqual(r.store.listEvents(sessionId, 0).events, before);
          assert.equal(r.store.bindings.latest(sessionId)?.generation, 1);
        }
        if (mode === "changed_head")
          assert.equal(r.store.bindings.latest(sessionId)?.head, "other-head");
        assert.equal(r.store.listSessions(f.workspace).length, 1);
        assert.equal(calls, rejected ? 2 : 1);
        assert.equal(f.agent.turnStarts, 1);
        assert.deepEqual(f.agent.serverResponses, []);
      }
    },
  );
