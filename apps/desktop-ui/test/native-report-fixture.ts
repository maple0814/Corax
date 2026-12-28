import {
  isCoraxEvent,
  type CoraxEvent,
  type Implementation,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";

export function nativeReportFixture() {
  let state = initialConversationState;
  const emit = (
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    turnId?: string,
    itemId?: string,
  ) => {
    const seq = state.lastSequence + 1;
    const event = {
      version: 1,
      eventId: `event-${seq}`,
      seq,
      type,
      payload,
      sessionId: "s",
      threadId: "root",
      turnId,
      itemId,
      occurredAt: new Date(seq * 1000).toISOString(),
    };
    if (!isCoraxEvent(event)) throw new Error("native_report_fixture");
    state = conversationReducer(state, { type: "runner_event", event });
  };
  const start = (turn: string) =>
    emit(
      "turn.started",
      {
        source: "native",
        nativeThread: "root",
        status: "running",
        model: turn === "first" ? "fixture-alpha" : "fixture-beta",
      },
      turn,
    );
  const finish = (turn: string) =>
    emit("turn.completed", { status: "completed" }, turn);
  const command = (name: string) => ({
    kind: "command",
    command: name,
    status: "completed",
    exitCode: 0,
    truncated: false,
  });
  start("first");
  const check = command("node --test verify.test.js");
  emit(
    "activity.updated",
    { ...check, status: "running", exitCode: null },
    "first",
    "tool-0",
  );
  emit(
    "activity.updated",
    { kind: "output", delta: "first-only", truncated: false },
    "first",
    "tool-0",
  );
  emit("activity.updated", check, "first", "tool-0");
  for (let i = 1; i < 32; i++)
    emit("activity.updated", command("echo first"), "first", `tool-${i}`);
  emit(
    "activity.updated",
    { kind: "diagnostic", code: "activity_limit" },
    "first",
    "tool-32",
  );
  finish("first");
  const report: Implementation = {
    version: 1,
    id: "snapshot",
    sessionId: "s",
    source: "native",
    basis: "first",
    createdAt: new Date(40000).toISOString(),
    status: "completed",
    retries: 0,
    changes: 0,
    tests: [{ seq: 4, path: "verify.test.js", exitCode: 0 }],
    gaps: ["evidence_incomplete", "source_empty"],
    files: [],
    actions: [],
  };
  emit("diagram.created", report);
  const before = state;
  for (const turn of ["next", "last"]) {
    start(turn);
    for (let i = 0; i < 32; i++)
      emit("activity.updated", command("echo later-only"), turn, `tool-${i}`);
    finish(turn);
  }
  const after = state;
  start("fresh");
  finish("fresh");
  emit("diagram.created", {
    ...report,
    id: "fresh-snapshot",
    basis: "fresh",
    createdAt: new Date(109000).toISOString(),
    tests: "unknown",
    gaps: ["source_empty"],
  });
  return { before, after, paired: state };
}
