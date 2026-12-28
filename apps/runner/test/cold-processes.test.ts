import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { isCoraxEvent, type CoraxEvent } from "@corax/protocol";
import type WebSocket from "ws";
import { client, coldProcesses } from "./fixtures/cold-processes.js";
import { waitForMessage } from "./fixtures/runner-server.js";

const marker = () => `sample-${randomUUID().slice(-12)}`;
const terminal = (socket: WebSocket) =>
  waitForMessage(
    socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
  );
test(
  "stdio cold restart: only a new message in the original domain resumes the saved native ID",
  {
    timeout: 60000,
  },
  async (t) => {
    const f = coldProcesses();
    t.after(f.cleanup);
    const sample = marker();
    let sessionId!: string, threadId!: string, first!: string, second!: string;
    let history: CoraxEvent[] = [];
    const followId = randomUUID();
    const recall = () => ({
      type: "turn.send" as const,
      sessionId,
      messageId: followId,
      text: "recall the sample",
    });
    async function replay(send: ReturnType<typeof client>) {
      const r = await send({ type: "session.replay", sessionId, lastSeq: 0 });
      assert(r.ok && r.replayComplete && r.events?.length);
      assert(
        r.events.every(
          (e) => e.sessionId === sessionId && e.threadId === threadId,
        ),
      );
      return r.events;
    }
    await f.boot("seed", async (socket) => {
      const send = client(socket);
      const created = await send({ type: "session.create" });
      assert(created.ok && created.threadId && created.sessionId);
      sessionId = created.sessionId;
      threadId = created.threadId;
      const [result] = await Promise.all([
        send({
          type: "turn.send",
          sessionId,
          messageId: randomUUID(),
          text: `remember ${sample}`,
        }),
        terminal(socket),
      ]);
      assert(result.ok && result.turnId);
      first = result.turnId;
      history = await replay(send);
      assert.equal(
        history
          .filter((e) => e.type === "message.delta" && e.turnId === first)
          .map((e) => e.payload.delta)
          .join(""),
        "recorded",
      );
      assert.equal(
        history.filter((e) => e.type === "turn.completed").length,
        1,
      );
    });
    const seed = [
      { stage: "seed", method: "thread/start", threadId },
      { stage: "seed", method: "turn/start", threadId, turnId: first },
    ];
    assert.deepEqual(f.calls(), seed);
    for (const stage of ["foreign", "diverged", "resume", "reopen"] as const) {
      const before = f.calls();
      await f.boot(stage, async (socket) => {
        const send = client(socket);
        const profile = (await send({ type: "agent.profile" })).profile;
        assert(profile && profile.capabilities.includes("resume"));
        assert.equal(
          profile.instanceId,
          stage === "foreign" ? "codex:other-test" : "codex:cold-test",
        );
        assert.deepEqual(
          (await send({ type: "session.list" })).sessions?.map((s) => s.id),
          [sessionId],
        );
        const open = await send({ type: "session.open", sessionId });
        assert.equal(open.threadId, threadId);
        assert.equal(
          open.continuation,
          stage === "foreign" ? "replay" : "resume",
        );
        assert.equal(open.readOnly, stage === "foreign");
        assert.deepEqual(await replay(send), history);
        assert.equal(
          (await send({ type: "session.status", sessionId })).error?.code,
          "session_not_found",
        );
        assert.deepEqual(f.calls(), before);
        if (stage === "foreign") {
          assert.equal(
            (await send(recall())).error?.code,
            "capability_unavailable",
          );
        } else if (stage === "diverged") {
          assert.equal((await send(recall())).error?.code, "native_diverged");
          assert.deepEqual(f.calls().slice(before.length), [
            { stage, method: "thread/list", threadId },
            { stage, method: "thread/read", threadId, turnId: first },
          ]);
        } else if (stage === "reopen") {
          assert.equal((await send(recall())).turnId, second);
          assert.equal(
            (await send({ ...recall(), text: "changed" })).error?.code,
            "request_id_conflict",
          );
        } else {
          const [result] = await Promise.all([
            send(recall()),
            terminal(socket),
          ]);
          assert(result.ok && result.turnId && result.turnId !== first);
          second = result.turnId;
          assert.equal((await send(recall())).turnId, second);
          const live = await send({ type: "session.status", sessionId });
          assert.deepEqual(live.nativeSelection, {
            id: "cold-model",
            effort: "medium",
          });
          const renewed = await replay(send);
          assert.deepEqual(renewed.slice(0, history.length), history);
          const added = renewed.slice(history.length);
          assert.equal(added[0].payload.reason, "native_resumed");
          assert.equal(
            added.filter((e) => e.payload.reason === "native_resumed").length,
            1,
          );
          for (const type of [
            "turn.started",
            "turn.completed",
            "message.created",
          ]) {
            assert.equal(added.filter((e) => e.type === type).length, 1);
          }
          assert.deepEqual(
            added
              .filter((e) => e.type === "turn.completed")
              .map((e) => e.turnId),
            [second],
          );
          assert.equal(
            added
              .filter((e) => e.type === "message.delta" && e.turnId === second)
              .map((e) => e.payload.delta)
              .join(""),
            sample,
          );
          history = renewed;
        }
        assert.deepEqual(await replay(send), history);
      });
      if (stage === "foreign" || stage === "reopen")
        assert.deepEqual(f.calls(), before);
    }
    assert.deepEqual(f.calls(), [
      ...seed,
      { stage: "diverged", method: "thread/list", threadId },
      { stage: "diverged", method: "thread/read", threadId, turnId: first },
      { stage: "resume", method: "thread/list", threadId },
      { stage: "resume", method: "thread/read", threadId, turnId: first },
      { stage: "resume", method: "thread/resume", threadId, turnId: first },
      { stage: "resume", method: "turn/start", threadId, turnId: second },
    ]);
  },
);
