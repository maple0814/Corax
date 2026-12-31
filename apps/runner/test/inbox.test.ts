import test from "node:test";
import assert from "node:assert/strict";
import {
  isCoraxCommand,
  isCoraxCommandResultEnvelope,
  type CoraxEvent,
  type SessionCursor,
} from "@corax/protocol";
import { setup } from "./fixtures/continuity.js";
import { revise, reviewPlan } from "../src/domain/plan/admission.js";

test("inbox: review precedes filtering and pagination; terminal outcomes exclude superseded and archived work", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  let r = f.launch();
  t.after(() => r.close());
  const sessionId = "old-group",
    threadId = "old-thread",
    workspace = f.workspace;
  const stamp = "2026-01-01T00:00:00.000Z";
  function create(
    id: string,
    status: "idle" | "failed",
    thread = id + "-thread",
  ) {
    r.store.saveSession({
      id,
      threadId: thread,
      workspace,
      status,
      createdAt: stamp,
      updatedAt: id === sessionId ? stamp : "2026-02-01T00:00:00.000Z",
      contextSnapshot: { workspace },
    });
  }
  create(sessionId, "idle", threadId);
  for (let i = 0; i < 12; i++) create(`newer-${i}`, i < 3 ? "failed" : "idle");
  function append(type: CoraxEvent["type"], payload: CoraxEvent["payload"]) {
    const seq = r.store.latestSequence() + 1;
    r.store.appendEvent({
      type,
      payload,
      seq,
      sessionId,
      threadId,
      eventId: `event-${seq}`,
      version: 1,
      occurredAt: stamp,
    });
  }
  async function list(shelf: "reviews" | "outcomes", before?: SessionCursor) {
    const command = {
      type: "session.list",
      shelf,
      includeTitles: true,
      page: { limit: 2, ...(before ? { before } : {}) },
    } as const;
    assert(isCoraxCommand(command));
    const result = await r.send(command);
    assert(result.ok && result.sessions, JSON.stringify(result.error));
    assert(
      isCoraxCommandResultEnvelope({
        ...result,
        kind: "result",
        version: 1,
        requestId: "fixture",
      }),
    );
    return { ...result, sessions: result.sessions };
  }
  const scope = {
    sessionId,
    workspace,
    profiles: [
      {
        id: "check",
        model: "sha256",
        harness: "checksum",
        capabilities: ["read"] as const,
        concurrency: 1,
      },
    ],
  };
  const revision = revise(
    {
      summary: "pending",
      risks: [],
      steps: [
        {
          stepId: "verify",
          title: "verify",
          description: "test",
          dependsOn: [],
          executorProfileId: "check",
          allowedCapabilities: ["read"],
          workspaceScope: ["test.txt"],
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
  append("plan.revised", { revision });
  const reviews = (await list("reviews")).sessions;
  assert.equal(reviews.length, 1);
  assert.deepEqual(reviews[0].inbox, {
    kind: "review",
    ref: revisionId,
    total: 1,
  });
  const pending = await list("outcomes");
  assert.equal(pending.sessions[0].inbox?.total, 3);
  assert(pending.nextSessionCursor);
  assert.equal(
    (await list("outcomes", pending.nextSessionCursor)).sessions.length,
    1,
  );
  const old = pending.sessions[0];
  r.store.desk.set(
    old.id,
    "organization",
    {
      thread: old.threadId,
      marks: { archived: true, pinned: false, favorite: false, revision: 1 },
    },
    0,
  );
  assert.equal((await list("outcomes")).sessions[0].inbox?.total, 2);
  const review = reviewPlan({ revision }, scope, revisionId, hash, "approved");
  append("plan.reviewed", { revision, review });
  assert.equal((await list("reviews")).sessions.length, 0);
  const fact = { runId: "run", revisionId, hash };
  append("run.fact", { ...fact, index: 1, state: "started" });
  append("run.fact", { ...fact, index: 2, state: "failed" });
  r.close();
  r = f.launch();
  const outcomes = await list("outcomes");
  assert.equal(outcomes.sessions[0].inbox?.total, 3);
  assert.equal(
    (await list("outcomes", outcomes.nextSessionCursor)).sessions[0].inbox
      ?.kind,
    "run",
  );
  append("run.fact", { ...fact, runId: "retry", index: 1, state: "started" });
  append("run.fact", { ...fact, runId: "retry", index: 2, state: "completed" });
  assert.equal((await list("outcomes")).sessions[0].inbox?.total, 2);
  append("plan.revised", { revision });
  append("plan.invalid", { code: "invalid_plan" });
  assert.equal((await list("reviews")).sessions.length, 0);
  assert.equal(f.agent.turnStarts, 0);
});
