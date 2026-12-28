import { isRunFact, type RunFact } from "@corax/protocol";
import { conversationReducer } from "../src/app/conversation-reducer.js";
import { retryFixture } from "./workflow-retry-fixture.js";

// Replay only approved run events. Use the same model and file in both attempts.
export function attemptDetails(
  scenario: "conflict" | "retry" | "cancel" | "legacy" | "empty",
  through = Infinity,
) {
  let c = retryFixture(1);
  const [run, step, binding, sibling] = retryFixture(4).facts!;
  const file = "approved.ts";
  c.plans![0].revision.draft.steps[0].workspaceScope = [file];
  const input = (digit: string) => [
    { file, bytes: 5, sha256: digit.repeat(64) },
  ];
  const second = { ...step, attempt: 2 };
  const events: RunFact[] = [];
  switch (scenario) {
    case "conflict":
      events.push(
        { ...step, state: "failed", detail: "target_exists" },
        { ...run, state: "failed" },
      );
      break;
    case "retry":
      events.push(
        { ...step, inputs: input("a") },
        { ...step, state: "stopping", detail: "retry_requested" },
        binding,
        { ...step, state: "retry" },
        { ...second, inputs: input("b") },
        { ...binding, attempt: 2, nativeThread: "second", nativeTurn: "two" },
        { ...second, state: "failed", detail: "input_changed" },
      );
      break;
    case "cancel":
      events.push(
        step,
        binding,
        { ...step, state: "stopping", detail: "stop_requested" },
        { ...step, state: "cancelled", detail: "cancelled" },
      );
      break;
    case "legacy":
      events.push(step, binding, {
        ...step,
        state: "succeeded",
        detail: "target_exists",
      });
      break;
    case "empty":
      events.push(
        { ...sibling, inputs: [] },
        {
          ...sibling,
          state: "failed",
          detail: "unrecognized_detail",
        },
      );
  }
  for (const [i, event] of events.slice(0, through).entries()) {
    const seq = c.lastSequence + 1;
    const payload = { ...event, index: i + 2 };
    if (!isRunFact(payload)) throw new Error("attempt_detail_fixture");
    c = conversationReducer(c, {
      type: "runner_event",
      live: false,
      event: {
        version: 1,
        sessionId: "s",
        threadId: "root",
        eventId: `e${seq}`,
        seq,
        type: "run.fact",
        occurredAt: new Date(seq * 1000).toISOString(),
        payload,
      },
    });
  }
  if (c.runGaps?.length) throw new Error("attempt_detail_gap");
  return c;
}
