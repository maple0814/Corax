import assert from "node:assert/strict";
import test from "node:test";
import type { CoraxEvent } from "@corax/protocol";
import { checkRuntimeTurn } from "../../../scripts/fixtures/runtime-turn.js";

function event(
  type: CoraxEvent["type"],
  sessionId = "s",
  turnId = "t",
  code = "PRIVATE",
): CoraxEvent {
  return {
    version: 1,
    seq: 1,
    eventId: "event",
    occurredAt: "2026-12-24T10:00:00.000Z",
    sessionId,
    threadId: "thread",
    turnId,
    type,
    payload: { code },
  };
}

test("packaged turn keeps only the current session and turn up to its first terminal, even before the send reply", async () => {
  const log = [event("turn.failed", "s", "old")];
  const response = await checkRuntimeTurn(log, "s", "planning", async () => {
    log.push(
      event("turn.failed", "other"),
      event("turn.interrupted", "s", "old"),
      event("plan.revised"),
      event("turn.completed"),
      event("turn.failed"),
      event("message.delta"),
    );
    return { turnId: "t" };
  });
  assert.deepEqual(
    response.events.map((e) => e.type),
    ["plan.revised", "turn.completed"],
  );
  assert.equal(response.start, 1);
  assert.equal(response.end, 5);
});

for (const [type, code, expected] of [
  ["turn.failed", "codex_turn_failed", "codex_turn_failed"],
  ["turn.failed", "codex_auth_required", "codex_auth_required"],
  ["turn.failed", "codex_turn_connection", "codex_turn_connection"],
  ["turn.failed", "codex_turn_stream_lost", "codex_turn_stream_lost"],
  ["turn.failed", "codex_turn_PRIVATE", "failed"],
  [
    "turn.failed",
    "unknown_turn_terminal_status",
    "unknown_turn_terminal_status",
  ],
  ["turn.failed", "PRIVATE", "failed"],
  ["turn.interrupted", "codex_auth_required", "interrupted"],
] as const) {
  test(`packaged memory stops on ${expected} without accepting late success or exposing the payload`, async () => {
    const log: CoraxEvent[] = [];
    let sends = 0;
    await assert.rejects(
      checkRuntimeTurn(log, "s", "memory", async () => {
        sends++;
        log.push(event(type, "s", "t", code), event("turn.completed"));
        return { turnId: "t" };
      }),
      { message: `runtime_memory_${expected}` },
    );
    assert.equal(sends, 1);
  });
}

test("a missing ID, old ID and missing terminal are distinct from a failed turn", async () => {
  await assert.rejects(
    checkRuntimeTurn([], "s", "first", async () => ({})),
    { message: "runtime_first_invalid_turn" },
  );
  await assert.rejects(
    checkRuntimeTurn([event("turn.completed")], "s", "second", async () => ({
      turnId: "t",
    })),
    { message: "runtime_second_invalid_turn" },
  );
  const log: CoraxEvent[] = [];
  await assert.rejects(
    checkRuntimeTurn(
      log,
      "s",
      "review",
      async () => {
        log.push(
          event("turn.completed", "other"),
          event("turn.completed", "s", "old"),
        );
        return { turnId: "t" };
      },
      1,
    ),
    { message: "runtime_review_terminal_timeout" },
  );
});
