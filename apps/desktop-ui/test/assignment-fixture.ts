import { defaultPolicy, remoteRef, type PlanView } from "@corax/protocol";
import { connectionIds } from "./api-response-fixture.js";
import { retryFixture } from "./workflow-retry-fixture.js";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";

export function assignments() {
  const original = retryFixture(0).plans![0];
  const r = original.revision;
  r.mainInstance = "codex:fixture";
  r.policy = { ...defaultPolicy };
  const [a, b] = r.draft.steps;
  a.title = b.title = "Check";
  r.draft.steps.push(
    { ...a, stepId: "join", title: "Join", dependsOn: ["a"] },
    { ...a, stepId: "last", title: "Verify", dependsOn: ["join"] },
  );
  const current: PlanView = { revision: structuredClone(r) };
  const next = current.revision;
  next.parentId = r.revisionId;
  next.revisionId = "next";
  next.hash = "2".repeat(64);
  next.changes = ["~join"];
  next.executors!.push({ ...next.executors![0], id: "main" });
  next.draft.steps[2].dependsOn = ["b"];
  next.draft.steps[2].executorProfileId = "main";
  return { original, current };
}

export function connectionAssignments() {
  const { original, current } = assignments();
  for (const [index, view] of [original, current].entries()) {
    const r = view.revision;
    r.author = "fixture · same";
    r.mainInstance = r.plannerRef = remoteRef(connectionIds[0], "same");
    r.draft.steps = [{ ...r.draft.steps[0], executorProfileId: "custom" }];
    r.changes = [];
    r.executors = [
      {
        ...r.executors![0],
        id: "custom",
        harness: "api",
        version: "chat-v1",
        ref: remoteRef(connectionIds[index], "same"),
      },
    ];
  }
  return { original, current };
}

export function returnedAssignment(
  marker: { itemId?: string; turnId?: string } = { itemId: "adjust:a" },
  invalid = false,
) {
  const { original } = assignments();
  const r = original.revision;
  r.draft.steps = r.draft.steps.slice(0, 2);
  r.draft.steps[0].executorProfileId = "codex";
  r.draft.steps[1].executorProfileId = "main";
  r.draft.steps[1].dependsOn = [];
  r.executors![0].id = "codex";
  r.executors![0].model = "chosen";
  r.executors!.push({ ...r.executors![0], id: "main", model: "default" });
  const main = structuredClone(r);
  main.revisionId = "byMain";
  main.parentId = r.revisionId;
  main.hash = "b".repeat(64);
  main.draft.steps[0].executorProfileId = "main";
  main.executors = [{ ...r.executors![0], id: "main", model: "default" }];
  main.changes = ["~a"];
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: "s",
    threadId: "root",
  };
  function replay(
    type: "plan.revised" | "plan.reviewed" | "plan.invalid",
    payload: Record<string, unknown>,
    ids: typeof marker = {},
  ) {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        version: 1,
        seq,
        eventId: `event-${seq}`,
        sessionId: "s",
        threadId: "root",
        occurredAt: r.createdAt,
        type,
        payload,
        ...ids,
      },
    });
  }
  replay("plan.revised", { revision: r }, { turnId: "plan" });
  replay("plan.reviewed", original);
  if (invalid) replay("plan.invalid", { code: "invalid_plan" });
  replay("plan.revised", { revision: main }, marker);
  return state;
}
