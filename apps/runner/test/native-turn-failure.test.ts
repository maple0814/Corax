import assert from "node:assert/strict";
import test from "node:test";
import { isCoraxEvent } from "@corax/protocol";
import { setup } from "./fixtures/continuity.js";

const cases = [
  ["usageLimitExceeded", "codex_turn_limit"],
  ["unauthorized", "codex_auth_required"],
  [
    {
      httpConnectionFailed: { httpStatusCode: 401, details: "PRIVATE_DETAIL" },
    },
    "codex_turn_connection",
  ],
  ["responseStreamConnectionFailed", "codex_turn_stream_open"],
  [
    { responseStreamDisconnected: { additionalDetails: "PRIVATE_DETAIL" } },
    "codex_turn_stream_lost",
  ],
  ["serverOverloaded", "codex_turn_overloaded"],
  ["badRequest", "codex_turn_request"],
  ["internalServerError", "codex_turn_internal"],
  ["PRIVATE_DETAIL", "codex_turn_failed"],
  [{ unauthorized: {}, badRequest: {} }, "codex_turn_failed"],
  [["unauthorized"], "codex_turn_failed"],
  [null, "codex_turn_failed"],
] as const;
for (const [i, [info, expected]] of cases.entries())
  test(
    "native failed chat preserves only the confirmed category across a cold reopen: " +
      (i + 1),
    async (t) => {
      const f = setup();
      t.after(f.cleanup);
      let r = f.launch();
      t.after(() => r.close());
      const { sessionId, threadId } = await r.send({ type: "session.create" });
      assert(sessionId && threadId);
      const cmd = {
        type: "turn.send",
        sessionId,
        messageId: "one",
        text: "first question",
      } as const;
      const { turnId } = await r.send(cmd);
      assert(turnId);
      const original = r.store.bindings.latest(sessionId)!.nativeId;
      const params = {
        threadId: original,
        turn: {
          id: turnId,
          status: "failed",
          error: {
            message: "PRIVATE_DETAIL unauthorized",
            codexErrorInfo: info,
          },
        },
      };
      for (const wrong of [
        { threadId: "other" },
        { turnId: "other" },
        { thread: { id: "other" } },
        { turn: { ...params.turn, id: "other" } },
      ])
        r.notify("turn/completed", { ...params, ...wrong });
      const events = () => r.store.listEvents(sessionId, 0).events;
      assert(!events().some((e) => e.type === "turn.failed"));
      r.notify("turn/completed", params);
      r.notify("turn/completed", {
        threadId: original,
        turn: { id: turnId, status: "completed" },
      });
      const log = events();
      const failures = log.filter((e) => e.type === "turn.failed");
      assert.equal(failures.length, 1);
      const failure = failures[0];
      assert(isCoraxEvent(failure));
      assert.equal(failure.turnId, turnId);
      assert.equal(failure.payload.code, expected);
      assert.doesNotMatch(
        JSON.stringify(log),
        /PRIVATE_DETAIL|codexErrorInfo|httpStatusCode|unauthorized|additionalDetails|httpConnectionFailed/,
      );
      r.close();
      r = f.launch();
      assert.deepEqual(
        (await r.send({ type: "session.replay", sessionId, lastSeq: 0 }))
          .events,
        log,
      );
      assert.equal((await r.send(cmd)).turnId, turnId);
      assert.equal(f.agent.turnStarts, 1);
      assert.deepEqual(f.agent.serverResponses, []);
    },
  );

test("a contradictory status, unrelated error notification or non-failure cannot supply a diagnostic", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const r = f.launch();
  t.after(() => r.close());
  const { sessionId } = await r.send({ type: "session.create" });
  assert(sessionId);
  const threadId = r.store.bindings.latest(sessionId)!.nativeId;
  for (const [status, expected] of [
    ["failed", "codex_turn_failed"],
    ["interrupted", undefined],
    ["completed", undefined],
    ["foreign", "unknown_turn_terminal_status"],
  ] as const) {
    const { turnId } = await r.send({
      type: "turn.send",
      sessionId,
      messageId: status,
      text: "question",
    });
    assert(turnId);
    const error = {
      codexErrorInfo: "serverOverloaded",
      message: "PRIVATE_DETAIL",
    };
    r.notify("error", { threadId, turnId, error });
    r.notify("turn/completed", {
      threadId,
      ...(status === "failed" ? { status: "completed" } : {}),
      turn: { id: turnId, status, error },
    });
    const terminal: import("@corax/protocol").CoraxEvent | undefined = r.store
      .listEvents(sessionId, 0)
      .events.find(
        (e) =>
          e.turnId === turnId &&
          ["turn.failed", "turn.completed", "turn.interrupted"].includes(
            e.type,
          ),
      );
    assert(terminal);
    assert.equal(terminal.payload.code, expected);
    assert.doesNotMatch(
      JSON.stringify(terminal),
      /PRIVATE_DETAIL|codexErrorInfo|serverOverloaded/,
    );
  }
});
