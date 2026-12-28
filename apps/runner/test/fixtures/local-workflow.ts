import type { CoraxEvent } from "@corax/protocol";
import { revise, reviewPlan } from "../../src/domain/plan/admission.js";
import type { SqliteStore } from "../../src/persistence/sqlite-store.js";

export function recordWorkflow(
  store: SqliteStore,
  workspace: string,
  sessionId: string,
  threadId: string,
  runId: string,
  outcome: "completed" | "failed" | "unknown",
  receipt: "recover" | "publish" = "recover",
) {
  const append = (type: CoraxEvent["type"], payload: CoraxEvent["payload"]) => {
    const seq = store.latestSequence() + 1;
    store.appendEvent({
      version: 1,
      seq,
      eventId: `record-${seq}`,
      type,
      sessionId,
      threadId,
      occurredAt: "2026-12-25T00:00:00Z",
      payload,
    });
  };
  const scope = {
    workspace,
    sessionId,
    profiles: [
      {
        id: "checksum",
        model: "sha256",
        harness: "checksum",
        capabilities: ["read"] as const,
        concurrency: 1,
      },
    ],
  };
  const revision = revise(
    {
      summary: "PRIVATE_PLAN_TEXT",
      risks: [],
      steps: [
        {
          stepId: "verify",
          title: "PRIVATE_STEP_TITLE",
          description: "PRIVATE_STEP_DESCRIPTION",
          dependsOn: [],
          executorProfileId: "checksum",
          allowedCapabilities: ["read"],
          workspaceScope: ["PRIVATE_INPUT.txt"],
          expectedArtifacts: [],
          acceptanceCriteria: ["digest"],
          timeout: 5,
          retryPolicy: { maxRetries: 0 },
        },
      ],
    },
    scope,
    "planner",
  );
  const { revisionId, hash } = revision;
  const review = reviewPlan({ revision }, scope, revisionId, hash, "approved");
  append("plan.revised", { revision });
  append("plan.reviewed", { revision, review });
  const fact = { revisionId, hash, runId };
  const step = {
    ...fact,
    stepId: "verify",
    attempt: 1,
    harness: "checksum",
    model: "sha256",
  };
  append("run.fact", { ...fact, index: 1, state: "started" });
  append("run.fact", { ...step, index: 2, state: "dispatch" });
  if (outcome === "completed")
    append("run.fact", {
      ...step,
      index: 3,
      state: "verified",
      file: "PRIVATE_INPUT.txt",
      sha256: "a".repeat(64),
    });
  append("run.fact", {
    ...step,
    index: outcome === "completed" ? 4 : 3,
    state: outcome === "completed" ? "succeeded" : "failed",
    detail:
      outcome === "unknown"
        ? "executor_unknown"
        : outcome === "failed"
          ? "executor_failed"
          : "PRIVATE_WORKER_OUTPUT",
  });
  append("run.fact", {
    ...fact,
    index: outcome === "completed" ? 5 : 4,
    state: outcome === "completed" ? "completed" : "failed",
  });
  // Startup recovery detaches live carriers. For an online conversation
  // publish the projection without simulating a process restart.
  if (receipt === "publish")
    append("workflow.graph", store.workflow(sessionId, runId));
  else store.recoverInterrupted();
  append("workflow.assessed", {
    ...fact,
    model: "planner",
    result: "needs_review",
    summary: "PRIVATE_MODEL_OPINION",
  });
}
