import assert from "node:assert/strict";
import test from "node:test";
import {
  activeToolDurationMilliseconds,
  conversationTokenTotals,
} from "../src/features/conversation/conversation-metrics.js";
import type { ConversationTurnUsage } from "../src/features/conversation/turn-usage.js";

test("conversation token totals deduplicate native thread snapshots and add API receipts", () => {
  const usages: ConversationTurnUsage[] = [
    {
      turnId: "native-turn-1",
      source: "native",
      nativeThread: "native-thread",
      usage: {
        input: 40,
        total: 60,
        window: 100,
        cumulativeInput: 40,
        cumulativeOutput: 20,
        cumulativeCachedInput: 30,
      },
      sampledAt: "2026-12-28T02:00:01.000Z",
    },
    {
      turnId: "native-turn-2",
      source: "native",
      nativeThread: "native-thread",
      usage: {
        input: 50,
        total: 90,
        window: 100,
        cumulativeInput: 50,
        cumulativeOutput: 40,
        cumulativeCachedInput: 35,
      },
      sampledAt: "2026-12-28T02:00:02.000Z",
    },
    {
      turnId: "api-turn",
      source: "api",
      responses: [
        {
          model: "service/snapshot-1",
          usage: { input: 10, output: 5, total: 15, cachedInput: 4 },
        },
      ],
      sampledAt: "2026-12-28T02:00:03.000Z",
    },
  ];
  assert.deepEqual(conversationTokenTotals(usages), {
    total: 105,
    input: 60,
    output: 45,
    cachedInput: 39,
    uncachedInput: 21,
  });
});

test("active tool duration only counts running tools with a recorded start", () => {
  assert.equal(
    activeToolDurationMilliseconds(
      [
        {
          execution: {
            startedAt: "2026-12-28T02:00:00.000Z",
            tool: { status: "running" },
          },
        },
        {
          execution: {
            startedAt: "invalid",
            tool: { status: "running" },
          },
        },
        { execution: { tool: { status: "completed" } } },
      ],
      Date.parse("2026-12-28T02:00:03.500Z"),
    ),
    3_500,
  );
});
