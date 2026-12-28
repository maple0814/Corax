import assert from "node:assert/strict";
import test from "node:test";
import {
  contextOrder,
  contextSources,
  handoffTool,
  remoteRef,
  type ContextAudit,
  type CoraxEvent,
} from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import { historySummary } from "../src/app/history-summary.js";
import { handoffReceipt } from "../src/features/workbench/recorded-context.js";

test("read-only receipt belongs to one live API handoff, cannot switch turns or imply success", () => {
  const main = remoteRef("00000000-0000-4000-8000-000000000002", "helper");
  const handoff = "a".repeat(64);
  const receipt = { method: "corax.read_handoff.v1", handoff };
  const agent = { main, handoff, handoffTool, throughSeq: 12, source: "api" };
  for (const live of [false, true]) {
    let state = live
      ? {
          ...initialConversationState,
          sessionId: "s",
          threadId: "t",
          turnStatus: "starting" as const,
        }
      : initialConversationState;
    let seq = 13;
    const send = (
      type: CoraxEvent["type"],
      payload: CoraxEvent["payload"],
      turnId?: string,
    ) => {
      seq++;
      state = conversationReducer(state, {
        type: "runner_event",
        live,
        event: {
          type,
          payload,
          turnId,
          seq,
          version: 1,
          sessionId: "s",
          threadId: "t",
          itemId: type === "item.completed" ? `item-${seq}` : undefined,
          eventId: `e-${seq}`,
          occurredAt: "2026-12-25T00:00:00Z",
        },
      });
    };
    const observed = () => state.instances?.at(-1)?.handoffTool;
    send("turn.starting", { context: audit(12) });
    send("turn.started", agent, "one");
    send("item.completed", receipt, "wrong");
    send("item.completed", { ...receipt, handoff: "b".repeat(64) }, "one");
    assert.deepEqual(observed(), {});
    assert.equal(state.turnId, "one");
    send("item.completed", receipt, "one");
    const first = seq;
    send("item.completed", receipt, "one");
    send("turn.failed", agent, "one");
    send("item.completed", receipt, "one");
    assert.equal(state.turnId, undefined);
    assert.equal(state.instances?.at(-1)?.state, "failed");
    assert.equal(state.main, undefined);
    assert.deepEqual(observed(), { verifiedAt: first });
    send("turn.starting", { context: audit(12) });
    send("turn.started", { ...agent, handoffTool: undefined }, "two");
    send("item.completed", receipt, "two");
    assert.equal(observed(), undefined);
  }
});

function audit(historyThroughSeq: number): ContextAudit {
  return {
    version: 1,
    bytes: 180,
    tokenEstimate: 45,
    historyThroughSeq,
    fragments: contextOrder.map((source) => ({
      ...contextSources[source],
      source,
      bytes: source === "request" ? 10 : 0,
      state: source === "request" ? "included" : "empty",
      truncated: false,
      redacted: false,
      persistBody: false,
    })),
  };
}

test("context provenance stays with the recorded main turn, never copied from live preferences or exported", () => {
  const context = audit(12);
  const memory = context.fragments.find((f) => f.source === "memory")!;
  Object.assign(memory, { state: "included", bytes: 80 });
  let state = initialConversationState;
  const send = (
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    turnId?: string,
  ) => {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        version: 1,
        seq,
        eventId: `e-${seq}`,
        sessionId: "s",
        threadId: "thread",
        turnId,
        occurredAt: new Date().toISOString(),
        type,
        payload,
      },
    });
  };
  const scopes = ["global", "workspace"];
  for (const turn of ["recorded", "legacy"]) {
    send("turn.starting", {
      context,
      ...(turn === "recorded" ? { memoryScopes: scopes } : {}),
    });
    send("turn.started", { source: "native", nativeThread: "thread" }, turn);
    assert.doesNotMatch(historySummary(state), /memoryScopes|global/);
    send("turn.completed", {}, turn);
  }
  assert.deepEqual(
    state.runs.map((r) => r.context?.memoryScopes),
    [undefined, scopes],
  );
  assert.deepEqual(
    state.instances?.map((r) => r.context?.memoryScopes),
    [scopes, undefined],
  );
  assert(!("memoryScopes" in context));
  const receipt = {
    source: "native",
    main: "codex",
    handoff: "1".repeat(64),
    throughSeq: 12,
  };
  assert.equal(handoffReceipt(receipt, context), receipt.handoff);
  for (const patch of [
    { source: "api" },
    { throughSeq: 11 },
    { handoff: "private" },
    { main: undefined },
  ])
    assert.equal(handoffReceipt({ ...receipt, ...patch }, context), undefined);
  assert.equal(handoffReceipt(receipt), undefined);
});

test("replay keeps each audit with its run, including interrupted recovery and legacy turns", () => {
  let state = initialConversationState;
  let seq = 0;
  function replay(
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    turnId?: string,
    threadId = "thread",
  ) {
    seq++;
    const event: CoraxEvent = {
      version: 1,
      seq,
      type,
      eventId: `e-${seq}`,
      sessionId: "session",
      threadId,
      turnId,
      itemId: type === "message.delta" ? "same-item" : undefined,
      payload,
      occurredAt: "2026-12-23T00:00:00Z",
    };
    state = conversationReducer(state, { type: "runner_event", event });
  }
  replay("turn.starting", { context: audit(0) });
  replay("turn.started", {}, "one");
  replay("message.delta", { delta: "first" }, "one");
  replay("turn.completed", {}, "one");
  replay("turn.starting", { context: audit(3) });
  replay("turn.starting", { context: audit(999) }, undefined, "wrong-thread");
  replay("turn.started", {}, "two");
  replay("message.delta", { delta: "second" }, "two");
  replay("session.status", { status: "interrupted", reason: "runner_restart" });
  replay("turn.started", {}, "legacy");
  replay("turn.failed", {}, "legacy");
  assert.equal(state.context, undefined);
  assert.deepEqual(
    state.runs.map((run) => run.context?.historyThroughSeq),
    [undefined, 3, 0],
  );
  assert.deepEqual(
    state.messages.map((message) => message.text),
    ["first", "second"],
  );
  assert.doesNotMatch(
    historySummary(state),
    /historyThroughSeq|provenance|first|second/,
  );
});
