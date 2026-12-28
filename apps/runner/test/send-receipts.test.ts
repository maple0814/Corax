import assert from "node:assert/strict";
import { once } from "node:events";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import WebSocket from "ws";
import { isCoraxEvent, type CoraxEvent } from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  startFixture,
  waitForMessage,
  type Fixture,
} from "./fixtures/runner-server.js";
import { setup } from "./fixtures/continuity.js";
import { CodexRpcError } from "../src/codex/rpc.js";

async function disconnect(f: Fixture) {
  const closed = once(f.socket, "close");
  f.socket.close();
  await closed;
}
async function reconnect(f: Fixture) {
  f.socket = new WebSocket(
    "ws://127.0.0.1:" + f.port + "/ws",
    ["corax.v1", "corax.auth." + f.token],
    { headers: { origin: "http://127.0.0.1:4173" } },
  );
  await waitForMessage(f.socket, (m) => m.kind === "ready");
}
async function replay(
  f: Fixture,
  sessionId: string,
  lastSeq: number,
  request: string,
) {
  const result = await sendCommand(f, request, {
    type: "session.replay",
    sessionId,
    lastSeq,
  });
  assert(
    result.ok &&
      result.replayComplete &&
      "events" in result &&
      Array.isArray(result.events),
  );
  const events: CoraxEvent[] = result.events.filter(isCoraxEvent);
  assert.equal(events.length, result.events.length);
  return events;
}

test("lost response, delayed start, UI disconnect and two cold opens resolve the same message without another dispatch", async (t) => {
  let f = await openFixture();
  t.after(async () => f.close());
  const { sessionId, threadId } = await sendCommand(f, "session", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const send = {
    type: "turn.send",
    sessionId,
    text: "marker",
    messageId: "same",
  } as const;
  f.codex.failStartTurn = "before_accept";
  assert.equal(
    (await sendCommand(f, "request", send)).error?.code,
    "turn_start_uncertain",
  );
  f.codex.emitNotification("turn/started", {
    threadId: "other",
    turnId: "wrong",
  });
  assert.equal(
    (await sendCommand(f, "request", send)).error?.code,
    "turn_start_uncertain",
  );
  const initial = await replay(f, sessionId, 0, "before");
  assert.equal(initial.at(-1)?.payload.reason, "turn_start_uncertain");
  const ids = { threadId, turnId: "confirmed" };
  f.codex.emitNotification("turn/started", ids);
  f.codex.emitNotification("turn/started", ids);
  f.codex.emitNotification("item/agentMessage/delta", {
    ...ids,
    itemId: "answer",
    delta: "first part ",
  });
  const stream = await replay(f, sessionId, initial.at(-1)!.seq, "during");
  assert.equal(stream.filter((e) => e.type === "turn.started").length, 1);
  assert.equal(
    stream.find((e) => e.type === "turn.started")?.payload.messageId,
    "same",
  );
  await disconnect(f);
  f.codex.emitNotification("item/agentMessage/delta", {
    ...ids,
    itemId: "answer",
    delta: "second part",
  });
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: ids.turnId, status: "completed" },
  });
  await reconnect(f);
  const tail = await replay(f, sessionId, stream.at(-1)!.seq, "after");
  const all = [...initial, ...stream, ...tail];
  assert.deepEqual(
    all.map((e) => e.seq),
    all.map((_, i) => i + 1),
  );
  assert.deepEqual(
    all
      .filter((e) => e.type === "message.created")
      .map((e) => e.payload.messageId),
    ["same"],
  );
  assert.equal(
    all
      .filter((e) => e.type === "message.delta")
      .map((e) => e.payload.delta)
      .join(""),
    "first part second part",
  );
  assert.deepEqual(
    tail.filter((e) => e.type === "turn.completed").map((e) => e.turnId),
    [ids.turnId],
  );
  assert.equal(
    (
      await sendCommand(f, "beyond", {
        type: "session.replay",
        sessionId,
        lastSeq: all.at(-1)!.seq + 1,
      })
    ).error?.code,
    "event_replay_incomplete",
  );
  for (let i = 0; i <= 2; i++) {
    if (i) {
      await disconnect(f);
      await f.stopRunner();
      f = await startFixture(f.projectRoot, f.workspace, "dev-reopen-" + i);
    }
    const [same, other] = await Promise.all([
      sendCommand(f, "request", send),
      sendCommand(f, "same-message", send),
    ]);
    for (const result of [same, other]) {
      assert.equal(result.ok, true);
      assert.equal(result.sessionId, sessionId);
      assert.equal(result.threadId, threadId);
      assert.equal(result.turnId, ids.turnId);
    }
    assert.equal(
      (await sendCommand(f, "conflict", { ...send, text: "altered" })).error
        ?.code,
      "request_id_conflict",
    );
    assert.equal(f.codex.turnStarts, i === 0 ? 1 : 0);
    assert.equal(f.codex.threadStarts, i === 0 ? 1 : 0);
    const saved = await replay(f, sessionId, 0, "all");
    assert.deepEqual(saved.slice(0, all.length), all);
    assert.equal(saved.filter((e) => e.type === "turn.started").length, 1);
  }
});

for (const mode of [
  "rejected",
  "auth",
  "wrong_method",
  "lost",
  "rollback",
  "accepted",
] as const)
  test("send receipt after two cold opens: " + mode, async (t) => {
    const f = setup();
    t.after(f.cleanup);
    let r = f.launch();
    t.after(() => r.close());
    const { sessionId, threadId } = await r.send({ type: "session.create" });
    assert(sessionId && threadId);
    const request = {
      type: "turn.send",
      sessionId,
      text: "my request",
      messageId: "mine",
    } as const;
    const orig = f.agent.startTurn.bind(f.agent);
    const db = new DatabaseSync(r.store.path);
    const explicit = mode === "rejected" || mode === "auth";
    f.agent.startTurn = async (id, text) => {
      const accepted = await orig(id, text);
      if (mode === "rollback")
        db.exec(
          "CREATE TRIGGER prevent_receipt BEFORE UPDATE ON snapshot BEGIN SELECT RAISE(ABORT,'fixture'); END;",
        );
      if (mode === "lost") throw new Error("response lost");
      if (explicit || mode === "wrong_method")
        throw new CodexRpcError(
          mode === "wrong_method" ? "thread/read" : "turn/start",
          mode === "auth" ? 401 : -1,
          "refused",
        );
      return accepted;
    };
    try {
      if (mode === "rollback") {
        await assert.rejects(r.send(request), /fixture/);
        db.exec("DROP TRIGGER prevent_receipt");
      } else {
        const result = await r.send(request);
        if (mode === "accepted") {
          assert(result.turnId);
          r.finish(threadId, result.turnId);
        } else
          assert.equal(
            result.error?.code,
            explicit
              ? mode === "auth"
                ? "codex_auth_required"
                : "turn_rejected"
              : "turn_start_uncertain",
          );
      }
      const started = mode === "accepted";
      assert.equal(
        db
          .prepare(
            "SELECT turn_id FROM turn_receipt WHERE message_id='send:mine'",
          )
          .get()?.turn_id,
        started ? "turn-1" : null,
      );
      assert.equal(
        db.prepare("SELECT COUNT(*) AS n FROM turn").get()?.n,
        started ? 1 : 0,
      );
      assert.equal(
        r.store.bindings.latest(sessionId)?.head,
        started ? "turn-1" : undefined,
      );
      const events = r.store.listEvents(sessionId, 0).events;
      assert.equal(
        events.filter((e) => e.type === "turn.started").length,
        started ? 1 : 0,
      );
      if (explicit)
        assert.equal(events.at(-1)?.payload.reason, "turn_rejected");
    } finally {
      db.close();
    }
    for (let i = 0; i < 2; i++) {
      r.close();
      r = f.launch();
      const retry = await r.send(request);
      if (mode === "accepted") assert.equal(retry.turnId, "turn-1");
      else
        assert.equal(
          retry.error?.code,
          explicit
            ? mode === "auth"
              ? "codex_auth_required"
              : "turn_rejected"
            : "turn_state_unknown",
        );
      assert.equal(
        (await r.send({ ...request, text: "different" })).error?.code,
        "request_id_conflict",
      );
      assert.equal(f.agent.turnStarts, 1);
      assert.equal(f.agent.threadStarts, 1);
      assert.deepEqual(f.agent.resumes, []);
      assert.equal(
        r.store
          .listEvents(sessionId, 0)
          .events.filter((e) => e.type === "message.created").length,
        1,
      );
    }
    if (explicit) {
      f.agent.startTurn = orig;
      const next = await r.send({ ...request, messageId: "new" });
      assert(next.turnId);
      r.finish(threadId, next.turnId);
      assert.equal(f.agent.turnStarts, 2);
    }
  });

test("interleaved broadcasts link to the previous event in their session and reject a foreign cursor", async (t) => {
  const f = await openFixture();
  t.after(() => f.close());
  const live: CoraxEvent[] = [];
  f.socket.on("message", (raw) => {
    const frame = JSON.parse(raw.toString());
    if (frame.kind === "event" && isCoraxEvent(frame.event))
      live.push(frame.event);
  });
  const { sessionId: a } = await sendCommand(f, "a", {
    type: "session.create",
  });
  const { sessionId: b } = await sendCommand(f, "b", {
    type: "session.create",
  });
  assert(a && b && a !== b);
  assert(
    (
      await sendCommand(f, "send-a", {
        type: "turn.send",
        sessionId: a,
        text: "one",
        messageId: "one",
      })
    ).ok,
  );
  const first = await replay(f, a, 0, "history-a");
  const second = await replay(f, b, 0, "history-b");
  assert(
    first.length >= 3 &&
      second.length >= 1 &&
      first[0]!.seq < second[0]!.seq &&
      second[0]!.seq < first[1]!.seq,
  );
  for (const rows of [first, second]) {
    assert.deepEqual(
      live.filter((e) => e.sessionId === rows[0]!.sessionId),
      rows,
    );
    assert.deepEqual(
      rows.map((e) => e.previousSessionSeq),
      [0, ...rows.slice(0, -1).map((e) => e.seq)],
    );
  }
  assert.deepEqual(await replay(f, a, first[0]!.seq, "tail-a"), first.slice(1));
  assert.equal(
    (
      await sendCommand(f, "wrong-cursor", {
        type: "session.replay",
        sessionId: a,
        lastSeq: second[0]!.seq,
      })
    ).error?.code,
    "event_replay_incomplete",
  );
});
