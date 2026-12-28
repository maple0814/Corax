import assert from "node:assert/strict";
import test from "node:test";
import {
  formatTurnDuration,
  recordTurnStart,
  recordTurnTerminal,
  turnDurationMilliseconds,
} from "../src/features/conversation/turn-timing.js";

test("turn duration uses recorded start and terminal timestamps", () => {
  const startedAt = "2026-12-21T02:00:00.000Z";
  const endedAt = "2026-12-21T02:10:10.000Z";
  const started = recordTurnStart([], "turn-1", 3, startedAt);
  const finished = recordTurnTerminal(
    started,
    "turn-1",
    29,
    endedAt,
    "completed",
  );
  assert.equal(
    turnDurationMilliseconds(
      finished[0]!,
      Date.parse("2026-12-21T03:00:00.000Z"),
    ),
    610_000,
  );
  assert.equal(formatTurnDuration(610_000, "zh-CN"), "10 分 10 秒");
  assert.equal(formatTurnDuration(12_000, "en-US"), "12 seconds");
});

test("unknown and invalid timing never invent an elapsed duration", () => {
  const started = recordTurnStart([], "turn-1", 3, "not-a-date");
  assert.equal(turnDurationMilliseconds(started[0]!, 12_000, true), undefined);
  const terminal = recordTurnTerminal(
    started,
    "turn-1",
    4,
    "also-not-a-date",
    "interrupted",
  );
  assert.equal(turnDurationMilliseconds(terminal[0]!), undefined);
  assert.equal(
    turnDurationMilliseconds(
      { turnId: "turn-2", firstSeq: 1, startedAt: "2026-12-21T02:00:00.000Z" },
      12_000,
    ),
    undefined,
  );
});

test("turn timings are bounded and a repeated start cannot reset a recorded origin", () => {
  let timings = recordTurnStart([], "turn-1", 1, "2026-12-21T02:00:00.000Z");
  timings = recordTurnStart(timings, "turn-1", 2, "2026-12-21T02:05:00.000Z");
  assert.deepEqual(timings, [
    {
      turnId: "turn-1",
      firstSeq: 1,
      startedAt: "2026-12-21T02:00:00.000Z",
    },
  ]);

  for (let index = 0; index < 260; index++)
    timings = recordTurnStart(
      timings,
      `turn-${index + 2}`,
      index + 2,
      "2026-12-21T02:00:00.000Z",
    );
  assert.equal(timings.length, 256);
  assert.equal(timings[0]?.turnId, "turn-6");
});
