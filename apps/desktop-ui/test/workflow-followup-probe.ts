import assert from "node:assert/strict";
import type { CoraxEvent } from "@corax/protocol";
import { isObservation } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
} from "../src/app/conversation-reducer.js";
import { revisionEvidence } from "../src/features/workbench/workflow-evidence.js";
import { workflowFollowup } from "../src/features/workbench/workflow-followup.js";
import { projectFlow } from "../src/features/workbench/workflow-projection.js";
import { translate } from "../src/i18n/index.js";

// Test entry point for the external probe. Only decoded Corax events cross
// this boundary; the desktop never gets a reference to the native adapter.
export function inspectFollowup(
  events: CoraxEvent[],
  reply?: { messageId: string; text: string; answer: string },
  retry = false,
) {
  const state = events.reduce(
    (previous, event) =>
      conversationReducer(previous, { type: "runner_event", event }),
    initialConversationState,
  );
  assert(state.sessionId && state.threadId && state.main === "codex");
  assert(!state.activeRun && !state.invalidPlan && !state.historyReadOnly);
  assert.equal(state.turnStatus, "completed");
  assert.equal(state.plans?.length, 1);
  const view = state.plans![0];
  const { facts, graph } = revisionEvidence(state, view);
  const draft = workflowFollowup(
    (key) => translate("en-US", key),
    projectFlow(view, facts, graph),
  );
  assert(draft);
  const rows = state.instances!;
  assert.equal(rows.length, (retry ? 4 : 2) + Number(!!reply));
  assert.equal(
    rows.filter((row) => row.role === "delegated").length,
    retry ? 3 : 1,
  );
  for (const row of rows) {
    const cancelled =
      retry && row.fact?.stepId === "s2" && row.fact.attempt === 1;
    assert(
      row.state === (cancelled ? "retry" : "completed") &&
        row.end &&
        row.thread &&
        row.turn,
    );
    const samples = events.filter(
      (e) =>
        e.type === "agent.observed" &&
        e.payload.nativeThread === row.thread &&
        e.payload.nativeTurn === row.turn,
    );
    const sample = samples.at(-1)?.payload;
    if (cancelled && !sample) {
      assert.equal(row.usage, undefined);
      continue;
    }
    assert(isObservation(sample) && sample.kind === "usage");
    assert.deepEqual(row.usage, sample.usage);
    if (row.role === "main") {
      assert(!sample.origin && row.thread === state.threadId);
    } else {
      assert(row.role === "delegated");
      assert.equal(
        row.thread === state.threadId,
        retry && row.fact?.stepId === "s1",
      );
      assert(
        sample.origin?.runId === graph!.runId &&
          sample.origin.stepId === (retry ? row.fact?.stepId : "analysis") &&
          sample.origin.attempt === row.fact?.attempt,
      );
    }
  }
  if (reply) {
    const { messageId: id, text, answer } = reply;
    const users = state.messages.filter((m) => m.role === "user");
    assert.equal(users.length, 2);
    assert(users[1].id === id && users[1].text === text);
    assert.equal(users[1].delivery, undefined);
    const last = state.messages.at(-1);
    assert(last && last.role === "assistant" && !last.streaming);
    assert.equal(last.text.trim(), answer);
    assert.equal(state.messages.at(-2)?.id, id);
  }
  return draft;
}
