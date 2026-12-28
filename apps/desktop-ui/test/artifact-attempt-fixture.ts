import type { RunFact } from "@corax/protocol";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import { evidenceFixture } from "./workflow-evidence-fixture.js";

// Replay the first failed attempt, a same-model sibling, a successful retry
// and an independent local checksum. Receipt numbers differ from terminal IDs.
export function artifactAttemptFixture(interrupted = false) {
  const { state: source, report, graph, rev } = evidenceFixture();
  const step = rev.draft.steps[0];
  const file = "check.js",
    sha256 = report.files[0].digest;
  step.title = "Create service";
  step.workspaceScope = [file];
  step.expectedArtifacts = [file];
  step.allowedCapabilities = ["create"];
  graph.nodes[0].title = step.title;
  rev.executors!.push({
    ...rev.executors![0],
    id: "verifier",
    model: "digest",
    harness: "checksum",
  });
  rev.draft.steps.push({
    ...step,
    stepId: "c",
    title: "Verify service",
    executorProfileId: "verifier",
    dependsOn: ["a"],
    expectedArtifacts: [],
    allowedCapabilities: ["read"],
    retryPolicy: { maxRetries: 0 },
  });
  const original = source.facts!;
  const a = original[10];
  const c = {
    ...a,
    stepId: "c",
    model: "digest",
    harness: "checksum",
    attempt: 1,
  };
  const facts: RunFact[] = [
    ...original.slice(0, 10),
    { ...a, state: "intent", file, sha256, index: 11 },
    { ...a, state: "created", file, sha256, index: 12, identity: "file" },
    { ...a, index: 13 },
    {
      ...c,
      index: 14,
      state: "dispatch",
      inputs: [{ file, sha256, bytes: 10 }],
    },
    { ...c, index: 15, state: "verified", file, sha256 },
    { ...c, index: 16, state: "succeeded" },
    { ...original[11], index: 17 },
  ];
  graph.nodes[0].evidence = 13;
  graph.nodes.push({
    ...graph.nodes[0],
    stepId: "c",
    title: "Verify service",
    dependsOn: ["a"],
    model: "digest",
    harness: "checksum",
    evidence: 16,
    retries: [],
  });
  graph.artifacts = [
    { stepId: "a", file, sha256, action: "created", index: 12 },
    { stepId: "c", file, sha256, action: "verified", index: 15 },
  ];
  report.changes = 1;
  report.files[0] = { ...report.files[0], step: "a", evidence: 12 };
  if (interrupted) {
    facts.splice(11, 6, {
      ...facts[16],
      state: "interrupted",
      index: 12,
      detail: "runner_restart",
    });
    graph.status = "interrupted";
    Object.assign(graph.nodes[0], { state: "interrupted", evidence: 11 });
    Object.assign(graph.nodes[2], { state: "skipped", evidence: 0, ms: 0 });
    graph.artifacts = [
      { ...graph.artifacts[0], action: "unconfirmed", index: 11 },
    ];
  }
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId: rev.sessionId,
    threadId: "root",
    historyReadOnly: true,
  };
  function replay(
    type: "plan.reviewed" | "run.fact" | "workflow.graph" | "diagram.created",
    payload: Record<string, unknown>,
  ) {
    const seq = state.lastSequence + 1;
    state = conversationReducer(state, {
      type: "runner_event",
      event: {
        version: 1,
        type,
        sessionId: rev.sessionId,
        threadId: "root",
        occurredAt: rev.createdAt,
        seq,
        eventId: "event" + seq,
        payload,
      },
    });
  }
  replay("plan.reviewed", source.plans![0]);
  for (const fact of facts) replay("run.fact", fact);
  replay("workflow.graph", graph);
  if (!interrupted) replay("diagram.created", report);
  return { state, report, graph };
}
