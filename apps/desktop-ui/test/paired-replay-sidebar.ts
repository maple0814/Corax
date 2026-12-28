import assert from "node:assert/strict";
import {
  isPlanView,
  isRunFact,
  remoteRef,
  type CoraxEvent,
} from "@corax/protocol";
import type { ConversationUiState } from "../src/app/conversation-state.js";
import { activeSidebarAgents } from "../src/app/sidebar-agents.js";

// The approved steps appear as waiting at run start, but only a bound call
// constitutes a running execution. Don't infer concurrent calls from row count.
export function checkSidebar(
  events: CoraxEvent[],
  replay: (events: CoraxEvent[]) => ConversationUiState,
) {
  const view = events.find((e) => e.type === "plan.reviewed")?.payload;
  assert(isPlanView(view) && view.review?.decision === "approved");
  const plan = view.revision;
  const pending = new Set<string>();
  const calls = new Map<string, string>();
  let peak = 0;
  let main = false;
  let bound = 0;
  for (const [index, event] of events.entries()) {
    const fact = event.payload;
    if (event.type === "turn.started") main = true;
    if (event.type === "turn.completed") main = false;
    if (event.type === "run.fact" && isRunFact(fact)) {
      if (fact.state === "started")
        for (const step of plan.draft.steps) pending.add(step.stepId);
      if (fact.state === "bound") {
        assert(fact.stepId && pending.has(fact.stepId) && fact.callId);
        calls.set(fact.stepId, fact.callId);
        bound++;
      }
      if (fact.state === "succeeded") {
        assert(
          fact.stepId &&
            calls.delete(fact.stepId) &&
            pending.delete(fact.stepId),
        );
      }
    }
    const state = replay(events.slice(0, index + 1));
    const rows = activeSidebarAgents(state.instances);
    assert.equal(rows.length, pending.size + Number(main));
    assert.equal(
      rows.some((row) => row.role === "main"),
      main,
    );
    for (const step of pending) {
      const agent = rows.find((row) => row.fact?.stepId === step);
      assert(agent?.role === "delegated");
      const call = calls.get(step);
      assert.equal(agent.state, call ? "running" : "waiting");
      if (!call) continue;
      assert.equal(agent.thread, call);
      const id = plan.draft.steps.find(
        (s) => s.stepId === step,
      )?.executorProfileId;
      const profile = plan.executors?.find((p) => p.id === id);
      assert(agent.model && agent.connectionId && profile?.ref);
      assert.equal(remoteRef(agent.connectionId, agent.model), profile.ref);
    }
    peak = Math.max(peak, calls.size);
  }
  assert.equal(pending.size, 0);
  assert.equal(bound, 2);
  return peak;
}
