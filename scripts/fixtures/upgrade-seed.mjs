// The minimal fixture tests the old storage API. Real 0.9 Runner recovery
// also needs the matching approval event and a distinct per-project marker.
export function seed(store, workspace, { revise, reviewPlan }, marker) {
  const now = "2026-12-23T00:00:00Z";
  for (const status of ["idle", "interrupted", "running"]) {
    const sessionId = "c-" + status,
      threadId = "th-" + status,
      turnId = "t-" + status;
    store.saveSession({
      id: sessionId,
      threadId,
      workspace,
      status,
      createdAt: now,
      updatedAt: now,
      contextSnapshot: { workspace, marker },
    });
    store.saveTurn({
      sessionId,
      threadId,
      turnId,
      startedAt: now,
      status: status === "idle" ? "completed" : status,
    });
    function append(type, payload) {
      const seq = store.latestSequence() + 1;
      store.appendEvent({
        version: 1,
        seq,
        eventId: "e" + seq,
        sessionId,
        threadId,
        occurredAt: now,
        type,
        payload,
      });
    }
    append("session.status", { status });
    if (status === "running") {
      seedPending(store, { sessionId, threadId, turnId, now, marker });
    }
    if (status !== "idle") continue;
    seedWorkflow(store, workspace, sessionId, { revise, reviewPlan }, append);
  }
  return store.workflow("c-idle", "run");
}

function seedPending(store, { sessionId, threadId, turnId, now, marker }) {
  const approval = {
    approvalId: "pending",
    sessionId,
    threadId,
    turnId,
    itemId: "item",
    status: "requested",
    occurredAt: now,
    expiresAt: now,
  };
  if (marker) {
    const seq = store.latestSequence() + 1;
    store.appendEvent(
      {
        version: 1,
        seq,
        eventId: "e" + seq,
        sessionId,
        threadId,
        turnId,
        itemId: approval.itemId,
        occurredAt: now,
        type: "approval.requested",
        payload: {
          approvalId: approval.approvalId,
          kind: "command",
          status: "requested",
          canAccept: false,
          occurredAt: now,
          expiresAt: now,
        },
      },
      { approval },
    );
  } else store.saveApproval(approval);
}

function seedWorkflow(
  store,
  workspace,
  sessionId,
  { revise, reviewPlan },
  append,
) {
  const step = {
    stepId: "check",
    title: "check",
    description: "verify",
    dependsOn: [],
    executorProfileId: "checksum",
    allowedCapabilities: ["read"],
    workspaceScope: ["fixture.txt"],
    expectedArtifacts: [],
    acceptanceCriteria: ["digest"],
    timeout: 5,
    retryPolicy: { maxRetries: 0 },
  };
  const profile = {
    id: "checksum",
    model: "sha256",
    harness: "checksum",
    capabilities: ["read"],
    concurrency: 1,
    version: "1",
  };
  const scope = { workspace, sessionId, profiles: [profile] };
  const plan = revise(
    { summary: "check", risks: [], steps: [step] },
    scope,
    "planner",
  );
  const { revisionId, hash } = plan;
  const review = reviewPlan(
    { revision: plan },
    scope,
    revisionId,
    hash,
    "approved",
  );
  append("plan.revised", { revision: plan });
  append("plan.reviewed", { revision: plan, review });
  const run = { runId: "run", revisionId, hash };
  const attempt = {
    ...run,
    stepId: "check",
    model: "sha256",
    harness: "checksum",
    attempt: 1,
    identity: "1",
  };
  append("run.fact", { ...run, index: 1, state: "started" });
  append("run.fact", { ...attempt, index: 2, state: "dispatch" });
  append("run.fact", {
    ...attempt,
    index: 3,
    state: "verified",
    file: "fixture.txt",
    sha256: "a".repeat(64),
  });
  append("run.fact", { ...attempt, index: 4, state: "succeeded" });
  append("run.fact", { ...run, index: 5, state: "completed" });
  append("workflow.graph", store.workflow(sessionId, "run"));
}
