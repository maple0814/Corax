import assert from "node:assert/strict";
import { record, type CoraxEvent } from "@corax/protocol";
import type { CodexNotification } from "../../apps/runner/src/codex/app-server.js";
import type { Probe } from "./delegation-runner.js";

export const terminal = (event: CoraxEvent) =>
  ["turn.completed", "turn.failed", "turn.interrupted"].includes(event.type);
export function observe(marker: string, other?: string) {
  let invalid = false;
  const starts: string[] = [],
    stops: string[] = [],
    inputs: boolean[] = [],
    inputTurns: string[] = [];
  const finishes = new Map<string, string>();
  const threads = new Set<string>();
  const fail = () => {
    invalid = true;
  };
  function notification({ method, params }: CodexNotification) {
    const { threadId, turn, item } = params;
    if (
      ![
        "turn/started",
        "turn/completed",
        "item/started",
        "item/completed",
      ].includes(method)
    )
      return;
    if (typeof threadId !== "string") return fail();
    threads.add(threadId);
    if (method.startsWith("turn/")) {
      if (!record(turn) || typeof turn.id !== "string") return fail();
      if (method === "turn/started") starts.push(turn.id);
      else if (typeof turn.status === "string" && !finishes.has(turn.id)) {
        finishes.set(turn.id, turn.status);
        if (turn.status === "interrupted") stops.push(turn.id);
      } else fail();
      return;
    }
    if (
      !record(item) ||
      !["userMessage", "agentMessage", "reasoning"].some((t) => t === item.type)
    )
      return fail();
    if (method === "item/started" && item.type === "userMessage") {
      if (
        typeof params.turnId !== "string" ||
        !Array.isArray(item.content) ||
        !item.content.length ||
        !item.content.every(
          (c) => record(c) && c.type === "text" && typeof c.text === "string",
        )
      )
        return fail();
      inputTurns.push(params.turnId);
      const text = item.content.map((c) => c.text).join("");
      if (other && text.includes(other)) return fail();
      inputs.push(text.includes(marker));
    }
  }
  return {
    starts,
    stops,
    finishes,
    threads,
    inputs,
    inputTurns,
    fail,
    notification,
    invalid: () => invalid,
  };
}
export async function verifyReplay(
  { command, events }: Pick<Probe, "command" | "events">,
  sessionId: string,
  threadId: string,
) {
  const { sessions } = await command({ type: "session.list" });
  assert(
    sessions?.length === 1 &&
      sessions[0].id === sessionId &&
      sessions[0].threadId === threadId,
  );
  const replay: CoraxEvent[] = [];
  let lastSeq = 0;
  for (let i = 0; i < 16; i++) {
    const page = await command({ type: "session.replay", sessionId, lastSeq });
    assert(page.events && page.nextSeq !== undefined && page.nextSeq > lastSeq);
    replay.push(...page.events);
    lastSeq = page.nextSeq;
    if (page.replayComplete) break;
    assert(i < 15);
  }
  assert(
    replay.every((e) => e.sessionId === sessionId && e.threadId === threadId),
  );
  assert.deepEqual(replay, events);
  assert(!events.some((e) => /^(approval|run|activity|plan)\./.test(e.type)));
}
