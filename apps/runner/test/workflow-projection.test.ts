import { test } from "node:test";
import assert from "node:assert/strict";
import { isCoraxEvent, type PlanStep } from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";

test("editing the DAG refuses cycles, produces a fresh proposal, and invalidates the previous start", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  f.codex.models = [{ id: "mock", isDefault: true, name: "test", efforts: [] }];
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "plan", {
    type: "turn.send",
    sessionId,
    text: "/corax orchestrate verify",
  });
  const step: PlanStep = {
    stepId: "a",
    title: "check",
    description: "check",
    allowedCapabilities: ["read"],
    acceptanceCriteria: ["ok"],
    dependsOn: [],
    workspaceScope: ["one.txt"],
    expectedArtifacts: [],
    executorProfileId: "codex",
    timeout: 5,
    retryPolicy: { maxRetries: 1 },
  };
  const done = waitForMessage(
    f.socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
  );
  f.codex.emitNotification("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "i",
    delta: JSON.stringify({
      summary: "steps",
      risks: [],
      steps: [
        step,
        { ...step, stepId: "b", dependsOn: ["a"] },
        { ...step, stepId: "c" },
      ],
    }),
  });
  f.codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  await done;
  const { revisionId, hash } = store.latestPlan(sessionId)!.revision;
  const scope = { sessionId, revisionId, hash };
  assert(
    (
      await sendCommand(f, "approve", {
        ...scope,
        type: "plan.review",
        decision: "approved",
      })
    ).ok,
  );
  const edit = {
    ...scope,
    type: "plan.adjust" as const,
    executor: "checksum",
    stepId: "a",
    dependsOn: ["b"],
  };
  assert(!(await sendCommand(f, "cycle", edit)).ok);
  assert.equal(store.latestPlan(sessionId)?.revision.hash, hash);
  assert(
    (await sendCommand(f, "change", { ...edit, stepId: "b", dependsOn: ["c"] }))
      .ok,
  );
  const next = store.latestPlan(sessionId)!;
  assert.equal(next.review, undefined);
  assert.equal(next.revision.parentId, revisionId);
  assert.deepEqual(next.revision.changes, ["~b"]);
  assert.equal(next.revision.draft.steps[1].executorProfileId, "checksum");
  assert.deepEqual(next.revision.draft.steps[1].dependsOn, ["c"]);
  assert.notEqual(next.revision.hash, hash);
  assert(!(await sendCommand(f, "old", { ...scope, type: "run.start" })).ok);
  const updated = {
    sessionId,
    revisionId: next.revision.revisionId,
    hash: next.revision.hash,
  };
  assert(
    !(await sendCommand(f, "unreviewed", { ...updated, type: "run.start" })).ok,
  );
  assert(!(await sendCommand(f, "stale-edit", { ...edit, dependsOn: [] })).ok);
  assert.equal(store.latestPlan(sessionId)?.revision.hash, updated.hash);
  assert(!store.hasRun(sessionId, revisionId));
  assert(!store.hasRun(sessionId, updated.revisionId));
  const log = store.listEvents(sessionId, 0).events;
  assert.equal(log.filter((e) => e.type === "plan.revised").length, 2);
  const reviews = log.filter((e) => e.type === "plan.reviewed");
  assert.equal(reviews.length, 1);
  assert.deepEqual(
    reviews[0]!.payload.revision,
    log.find((e) => e.type === "plan.revised")!.payload.revision,
  );
  assert.equal(f.codex.turnStarts, 1);
});
