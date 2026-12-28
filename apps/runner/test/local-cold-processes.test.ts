import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { isCoraxEvent, record, type CoraxEvent } from "@corax/protocol";
import { client, coldProcesses } from "./fixtures/cold-processes.js";
import { waitForMessage } from "./fixtures/runner-server.js";

test(
  "Corax local history crosses four Runner processes and model changes without native history calls",
  { timeout: 60000 },
  async (t) => {
    const f = coldProcesses(true);
    t.after(f.cleanup);
    const sample = `sample-${randomUUID().slice(-12)}`;
    let sessionId!: string, threadId!: string, first!: string, second!: string;
    let history: CoraxEvent[] = [];
    const firstMessage = randomUUID(),
      followMessage = randomUUID();
    const command = (follow = false) => ({
      type: "turn.send" as const,
      historySource: "corax" as const,
      sessionId,
      messageId: follow ? followMessage : firstMessage,
      text: follow ? "recall the sample" : `remember ${sample}`,
      selection: {
        id: follow ? "local-b" : "local-a",
        effort: "medium" as const,
      },
    });
    const replay = async (send: ReturnType<typeof client>) => {
      const result = await send({
        type: "session.replay",
        sessionId,
        lastSeq: 0,
        historySource: "corax",
      });
      assert(result.ok && result.replayComplete && result.events?.length);
      assert(
        result.events.every(
          (event) =>
            event.sessionId === sessionId && event.threadId === threadId,
        ),
      );
      return result.events;
    };
    for (const stage of [
      "local-seed",
      "local-foreign",
      "local-resume",
      "local-reopen",
    ] as const) {
      await f.boot(stage, async (socket) => {
        const send = client(socket);
        if (stage === "local-seed") {
          const created = await send({
            type: "session.create",
            historySource: "corax",
          });
          assert(created.ok && created.sessionId && created.threadId);
          sessionId = created.sessionId;
          threadId = created.threadId;
        }
        const before = stage === "local-seed" ? [] : f.calls();
        const sessions = await send({
          type: "session.list",
          page: { limit: 5 },
        });
        assert.deepEqual(
          sessions.sessions?.map((s) => s.id),
          [sessionId],
        );
        const opened = await send({
          type: "session.open",
          sessionId,
          historySource: "corax",
        });
        assert(
          opened.ok &&
            opened.threadId === threadId &&
            opened.continuation === "local" &&
            !opened.readOnly,
        );
        if (stage !== "local-seed") {
          assert.deepEqual(await replay(send), history);
          assert.deepEqual(f.calls(), before);
        }
        if (stage === "local-foreign") return;
        if (stage === "local-reopen") {
          assert.equal((await send(command())).turnId, first);
          assert.equal((await send(command(true))).turnId, second);
          assert.equal(
            (await send({ ...command(true), text: "changed" })).error?.code,
            "request_id_conflict",
          );
          assert.deepEqual(f.calls(), before);
          assert.deepEqual(await replay(send), history);
          return;
        }
        // A restarted Runner has not seen the desktop's earlier catalogue read.
        if (stage === "local-seed") {
          const catalog = await send({ type: "models.list" });
          assert(catalog.ok);
          assert.deepEqual(
            catalog.models?.map((model) => model.id),
            ["local-a", "local-b"],
          );
        }
        const terminal = waitForMessage(
          socket,
          (frame) =>
            isCoraxEvent(frame.event) && frame.event.type === "turn.completed",
        );
        const [reply, completion] = await Promise.allSettled([
          send(command(stage === "local-resume")),
          terminal,
        ]);
        assert.equal(reply.status, "fulfilled");
        const result = reply.value;
        assert(result.ok, JSON.stringify(result.error));
        assert.equal(completion.status, "fulfilled");
        assert(
          result.ok &&
            result.turnId &&
            result.sessionId === sessionId &&
            result.threadId === threadId,
        );
        if (stage === "local-seed") first = result.turnId;
        else {
          second = result.turnId;
          assert.notEqual(second, first);
        }
        const renewed = await replay(send);
        assert.deepEqual(renewed.slice(0, history.length), history);
        const delta = renewed.slice(history.length);
        assert.equal(
          delta.filter((event) => event.type === "message.created").length,
          1,
        );
        assert.equal(
          delta.filter((event) => event.type === "turn.completed").length,
          1,
        );
        assert.equal(
          delta
            .filter((event) => event.type === "message.delta")
            .map((event) => event.payload.delta)
            .join(""),
          stage === "local-seed" ? "recorded" : sample,
        );
        history = renewed;
      });
    }
    const calls = f.calls();
    assert(calls.every(record));
    assert.deepEqual(
      calls.map((c) => [c.stage, c.method, c.model]),
      [
        ["local-seed", "thread/start", undefined],
        ["local-seed", "turn/start", "local-a"],
        ["local-resume", "thread/start", undefined],
        ["local-resume", "turn/start", "local-b"],
      ],
    );
    assert.notEqual(calls[0].threadId, calls[2].threadId);
    assert.notEqual(calls[0].threadId, threadId);
  },
);
