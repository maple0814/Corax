import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { isCoraxEvent, record, type CoraxEvent } from "@corax/protocol";
import { client, coldProcesses } from "./fixtures/cold-processes.js";
import { waitForMessage } from "./fixtures/runner-server.js";
import { setup } from "./fixtures/continuity.js";
import { publicHistory } from "../src/context/public-history.js";

test("a lost local start commit survives two opens without forwarding the unconfirmed text to a different model", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let reads = 0;
  for (const method of ["list", "read", "resume"] as const)
    t.mock.method(f.agent.history, method, async () => {
      reads++;
      throw new Error("native_history_forbidden");
    });
  f.agent.models = ["local-a", "local-b"].map((id, i) => ({
    id,
    name: id,
    isDefault: i === 0,
    efforts: ["medium"],
    defaultEffort: "medium",
  }));
  let r = f.launch();
  t.after(() => r.close());
  const local = { historySource: "corax" as const };
  const { sessionId, threadId } = await r.send({
    ...local,
    type: "session.create",
  });
  assert(sessionId && threadId);
  assert((await r.send({ type: "models.list" })).ok);
  const send = {
    ...local,
    type: "turn.send" as const,
    sessionId,
    selection: { id: "local-a", effort: "medium" as const },
    text: "retain CONFIRMED_CONSTRAINT",
    messageId: "first",
  };
  const first = await r.send(send);
  assert(first.turnId);
  r.finish(r.store.bindings.latest(sessionId)!.nativeId, first.turnId);
  const attempted = { ...send, text: "LOST_START_BODY", messageId: "lost" };
  const db = new DatabaseSync(r.store.path);
  try {
    db.exec(
      "CREATE TRIGGER lose_start BEFORE INSERT ON event WHEN NEW.type='turn.started' BEGIN SELECT RAISE(ABORT,'lost_start_fixture'); END;",
    );
    await assert.rejects(r.send(attempted), /lost_start_fixture/);
    db.exec("DROP TRIGGER lose_start");
  } finally {
    db.close();
  }
  const events = () => r.store.listEvents(sessionId, 0).events;
  const before = events();
  assert.deepEqual(
    before.slice(-2).map((e) => e.type),
    ["message.created", "turn.starting"],
  );
  for (let i = 0; i < 2; i++) {
    r.close();
    r = f.launch();
    const open = await r.send({ ...local, type: "session.open", sessionId });
    assert(
      open.ok && open.threadId === threadId && open.continuation === "local",
    );
    assert.equal((await r.send(attempted)).error?.code, "turn_state_unknown");
    assert.equal(
      (await r.send({ ...attempted, text: "edited" })).error?.code,
      "request_id_conflict",
    );
    const after = events();
    assert.deepEqual(after.slice(0, -1), before);
    assert.equal(after.at(-1)?.type, "session.status");
    assert.deepEqual(after.at(-1)?.payload, {
      status: "interrupted",
      reason: "runner_restart",
    });
    assert.equal(after.at(-1)?.turnId, undefined);
    assert.equal(f.agent.turnStarts, 2);
    assert.equal(f.agent.threadStarts, 1);
  }
  assert((await r.send({ type: "models.list" })).ok);
  const next = await r.send({
    ...send,
    messageId: "new",
    text: "new question",
    selection: { id: "local-b", effort: "medium" },
  });
  assert(next.turnId && next.threadId === threadId);
  r.finish(r.store.bindings.latest(sessionId)!.nativeId, next.turnId);
  assert.deepEqual(
    f.agent.selections.map((s) => s?.id),
    ["local-a", "local-a", "local-b"],
  );
  assert.match(f.agent.prompts[2], /CONFIRMED_CONSTRAINT/);
  assert.match(f.agent.prompts[2], /new question/);
  assert.doesNotMatch(f.agent.prompts[2], /LOST_START_BODY/);
  assert.equal(
    events().filter((e) => e.payload.messageId === "lost").length,
    1,
  );
  assert.equal(reads, 0);
});

test("a late local start restores its question and partial answer after a restart", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const local = { historySource: "corax" as const };
  const { sessionId, threadId } = await r.send({
    ...local,
    type: "session.create",
  });
  assert(sessionId && threadId);
  const req = {
    ...local,
    type: "turn.send" as const,
    sessionId,
    messageId: "late",
    text: "retain this constraint",
  };
  const orig = f.agent.startTurn.bind(f.agent);
  f.agent.startTurn = async (id, text) => {
    await orig(id, text);
    throw new Error("lost reply");
  };
  assert.equal((await r.send(req)).error?.code, "turn_start_uncertain");
  const localHistory = () =>
    publicHistory(r.store, sessionId, threadId, "local");
  assert.equal(localHistory().content, "");
  const carrier = r.store.bindings.latest(sessionId)!.nativeId;
  r.started(carrier, "turn-1");
  r.notify("item/agentMessage/delta", {
    threadId: carrier,
    turnId: "turn-1",
    itemId: "first",
    delta: "partial note",
  });
  const through = r.store.latestSequence();
  const saved = r.store
    .listEvents(sessionId, 0)
    .events.filter((e) => e.type === "message.delta")
    .map((e) => e.payload.delta)
    .join("");
  assert(saved.startsWith("partial"));
  r.close();
  r = f.launch();
  const fit = localHistory();
  assert.equal(fit.throughSeq, through);
  assert.equal(
    fit.content,
    `User: retain this constraint\nAssistant: [unfinished response]\n${saved}`,
  );
  assert.equal((await r.send(req)).turnId, "turn-1");
  assert.equal(f.agent.turnStarts, 1);
});

for (const outcome of ["refused", "unknown"] as const)
  test(
    `local ${outcome} starts stay visible but out of model input across two restarts`,
    { timeout: 60000 },
    async (t) => {
      const f = coldProcesses(true);
      t.after(f.cleanup);
      const local = { historySource: "corax" as const };
      const sample = `sample-${randomUUID().slice(-12)}`;
      let sessionId!: string, threadId!: string;
      let events: CoraxEvent[] = [];
      let through = 0;
      const requests = [
        `remember ${sample}`,
        `UNCONFIRMED ${outcome}`,
        "continue from confirmed history",
      ].map((text, i) => ({
        ...local,
        type: "turn.send" as const,
        text,
        messageId: randomUUID(),
        selection: {
          id: i === 2 ? "local-b" : "local-a",
          effort: "medium" as const,
        },
      }));
      for (const stage of [
        "local-seed",
        "local-resume",
        "local-reopen",
      ] as const)
        await f.boot(stage, async (socket) => {
          const send = client(socket);
          const replay = async () => {
            const r = await send({
              ...local,
              type: "session.replay",
              sessionId,
              lastSeq: 0,
            });
            assert(r.ok && r.replayComplete && r.events?.length);
            assert(
              r.events.every(
                (e) => e.sessionId === sessionId && e.threadId === threadId,
              ),
            );
            assert.deepEqual(r.events.slice(0, events.length), events);
            return r.events;
          };
          const turn = async (i: 0 | 2) => {
            assert((await send({ type: "models.list" })).ok);
            const terminal = waitForMessage(
              socket,
              (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
            );
            const [result, done] = await Promise.all([
              send({ ...requests[i], sessionId }),
              terminal,
            ]);
            assert(
              result.ok &&
                result.turnId &&
                isCoraxEvent(done.event) &&
                done.event.turnId === result.turnId,
            );
            const log = await replay();
            assert.equal(
              log
                .filter(
                  (e) =>
                    e.type === "message.delta" && e.turnId === result.turnId,
                )
                .map((e) => e.payload.delta)
                .join(""),
              i === 0 ? "recorded" : "confirmed only",
            );
            through = done.event.seq;
            events = log;
          };
          if (stage === "local-seed") {
            const created = await send({ ...local, type: "session.create" });
            assert(created.sessionId && created.threadId);
            sessionId = created.sessionId;
            threadId = created.threadId;
            await turn(0);
            const attempted = await send({ ...requests[1], sessionId });
            assert.equal(
              attempted.error?.code,
              outcome === "unknown" ? "turn_start_uncertain" : "turn_rejected",
            );
            events = await replay();
            assert.equal(
              events.filter((e) => e.type === "turn.started").length,
              1,
            );
            return;
          }
          const before = f.calls();
          const open = await send({
            ...local,
            type: "session.open",
            sessionId,
          });
          assert(
            open.ok &&
              open.continuation === "local" &&
              open.threadId === threadId &&
              !open.readOnly,
          );
          const replayed = await replay();
          assert.equal(
            replayed.filter(
              (e) =>
                e.type === "message.created" &&
                e.payload.text === requests[1].text,
            ).length,
            1,
          );
          assert.equal(
            (await send({ ...requests[1], sessionId })).error?.code,
            outcome === "unknown" ? "turn_state_unknown" : "turn_rejected",
          );
          assert.equal(
            (await send({ ...requests[1], sessionId, text: "changed" })).error
              ?.code,
            "request_id_conflict",
          );
          const preview = await send({
            ...local,
            type: "agent.handoff",
            sessionId,
            target: "codex",
          });
          assert(preview.handoff);
          assert.doesNotMatch(preview.handoff.summary, /UNCONFIRMED/);
          assert(
            preview.handoff.summary.includes(sample) &&
              preview.handoff.truncated,
          );
          assert.equal(preview.handoff.throughSeq, through);
          assert.deepEqual(await replay(), replayed);
          assert.deepEqual(f.calls(), before);
          if (stage === "local-resume") await turn(2);
          else
            assert.match(preview.handoff.summary, /Assistant: confirmed only/);
        });
      const calls = f.calls();
      assert(calls.every(record));
      assert.deepEqual(
        calls.map((c) => [c.stage, c.method, c.model]),
        [
          ["local-seed", "thread/start", undefined],
          ["local-seed", "turn/start", "local-a"],
          ["local-seed", "turn/start", "local-a"],
          ["local-resume", "thread/start", undefined],
          ["local-resume", "turn/start", "local-b"],
        ],
      );
    },
  );
