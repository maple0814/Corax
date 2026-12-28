import { setTimeout as delay } from "node:timers/promises";
import { isCodexTurnFailureCode, type CoraxEvent } from "@corax/protocol";

type Stage = "first" | "second" | "review" | "planning" | "memory";

// The Runner can publish a terminal before acknowledging turn.send. Read only
// the window belonging to this request, including those early notifications.
export async function checkRuntimeTurn(
  log: readonly CoraxEvent[],
  sessionId: string,
  stage: Stage,
  send: () => Promise<{ turnId?: string }>,
  timeoutMs = 90000,
) {
  const start = log.length;
  const { turnId } = await send();
  const matches = (e: CoraxEvent) =>
    e.sessionId === sessionId && e.turnId === turnId;
  const fail = (reason: string): never => {
    throw new Error(`runtime_${stage}_${reason}`);
  };
  if (!turnId || log.slice(0, start).some(matches)) fail("invalid_turn");
  const deadline = performance.now() + timeoutMs;
  let index = start;
  for (;;) {
    while (index < log.length) {
      const event = log[index++];
      if (!matches(event)) continue;
      if (event.type === "turn.interrupted") fail("interrupted");
      if (event.type === "turn.failed") {
        const code = event.payload.code;
        if (
          code === "codex_turn_failed" ||
          isCodexTurnFailureCode(code) ||
          code === "unknown_turn_terminal_status"
        )
          fail(code);
        fail("failed");
      }
      if (event.type === "turn.completed")
        return {
          start,
          end: index,
          events: log.slice(start, index).filter(matches),
        };
    }
    const left = deadline - performance.now();
    if (left <= 0) fail("terminal_timeout");
    await delay(Math.min(40, left));
  }
}
