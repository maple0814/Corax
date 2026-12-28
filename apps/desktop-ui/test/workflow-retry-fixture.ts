import type { PlanView, RunFact, WorkflowGraph } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";

// Two steps on the same model. The first instance closes while its sibling
// is still active, then a second attempt starts on another native thread.
export function retryFixture(through = 12, uncertain = false) {
  const scope = {
    sessionId: "s",
    workspace: "fixture",
    revisionId: "rev",
    hash: "1".repeat(64),
  };
  const now = "2026-12-24T00:00:00Z";
  const view: PlanView = {
    revision: {
      ...scope,
      createdAt: now,
      parentId: null,
      changes: [],
      author: "fixture",
      executors: [
        {
          id: "exec",
          model: "same",
          provider: "fixture",
          harness: "codex",
          version: "v1",
        },
      ],
      draft: {
        summary: "two",
        risks: [],
        steps: ["a", "b"].map((stepId) => ({
          stepId,
          title: stepId,
          description: "read",
          executorProfileId: "exec",
          dependsOn: [],
          allowedCapabilities: ["read"],
          workspaceScope: [],
          expectedArtifacts: [],
          acceptanceCriteria: ["check"],
          timeout: 10,
          retryPolicy: { maxRetries: 1 },
        })),
      },
    },
    review: {
      ...scope,
      actor: "local_user",
      at: now,
      bindings: scope.hash,
      decision: "approved",
    },
  };
  const run = { runId: "run", revisionId: scope.revisionId, hash: scope.hash };
  const a = {
    ...run,
    stepId: "a",
    attempt: 1,
    model: "same",
    harness: "codex",
    identity: "v1",
  };
  const b = { ...a, stepId: "b" };
  const next = { ...a, attempt: 2 };
  const log: RunFact[] = [
    { ...run, index: 1, state: "started" },
    { ...a, index: 2, state: "dispatch" },
    {
      ...a,
      index: 3,
      state: "bound",
      nativeThread: "first",
      nativeTurn: "one",
    },
    { ...b, index: 4, state: "dispatch" },
    {
      ...b,
      index: 5,
      state: "bound",
      nativeThread: "sibling",
      nativeTurn: "other",
    },
    { ...a, index: 6, state: "stopping", detail: "retry_requested" },
    { ...a, index: 7, state: "retry" },
    { ...next, index: 8, state: "dispatch" },
    {
      ...next,
      index: 9,
      state: "bound",
      nativeThread: "second",
      nativeTurn: "two",
    },
    { ...b, index: 10, state: "succeeded" },
    { ...next, index: 11, state: "succeeded" },
    { ...run, index: 12, state: "completed" },
  ];
  const graph: WorkflowGraph = {
    ...run,
    generatedAt: now,
    status: "completed",
    changes: [],
    commands: [],
    tests: [],
    artifacts: [],
    nodes: view.revision.draft.steps.map(
      ({ stepId, title, description, dependsOn }) => ({
        stepId,
        title,
        description,
        dependsOn,
        model: "same",
        harness: "codex",
        ms: 1,
        state: "succeeded",
        error: null,
        evidence: stepId === "a" ? 11 : 10,
        retries: stepId === "a" ? [7] : [],
      }),
    ),
  };
  if (uncertain) {
    log.splice(
      6,
      6,
      { ...a, index: 7, state: "failed", detail: "executor_unknown" },
      { ...b, index: 8, state: "succeeded", detail: "executor_unknown" },
      { ...run, index: 9, state: "failed" },
    );
    graph.status = "failed";
    Object.assign(graph.nodes[0], {
      state: "failed",
      error: "executor_unknown",
      evidence: 7,
      retries: [],
    });
    graph.nodes[1].evidence = 8;
  }
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: scope.sessionId,
    threadId: "root",
  };
  function replay(
    type: "run.fact" | "plan.reviewed" | "workflow.graph",
    payload: Record<string, unknown>,
  ) {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        version: 1,
        sessionId: scope.sessionId,
        threadId: "root",
        occurredAt: now,
        eventId: `e${seq}`,
        seq,
        type,
        payload,
      },
    });
  }
  replay("plan.reviewed", view);
  for (const f of log.slice(0, through)) replay("run.fact", f);
  if (through >= log.length) replay("workflow.graph", graph);
  return state;
}
