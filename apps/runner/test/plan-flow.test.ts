import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync } from "node:fs";
import { isCoraxCommand, type PlanRevision } from "@corax/protocol";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";

test("review binds the latest immutable proposal; retries and malformed planner output cannot grant permission", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  });
  t.after(() => f.close());
  f.codex.models = [{ id: "mock", name: "Mock", efforts: [], isDefault: true }];
  const { sessionId: id, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(id && threadId);
  const draft = {
    summary: "create greeting",
    risks: ["file exists"],
    steps: [
      {
        stepId: "greet",
        title: "Greeting",
        description: "Write HELLO",
        dependsOn: [],
        executorProfileId: "codex",
        allowedCapabilities: ["create"],
        workspaceScope: ["greeting.txt"],
        expectedArtifacts: ["greeting.txt"],
        acceptanceCriteria: ["contains HELLO"],
        timeout: 60,
        retryPolicy: { maxRetries: 1 },
      },
    ],
  };
  async function propose(index: number, raw: string) {
    const { turnId } = await sendCommand(f, "plan-" + index, {
      type: "turn.send",
      sessionId: id!,
      text: "/corax orchestrate greet",
    });
    assert(turnId);
    const terminal = waitForMessage(
      f.socket,
      (m) => (m.event as { type?: string })?.type === "turn.completed",
    );
    for (const delta of [raw.slice(0, 10), raw.slice(10)])
      f.codex.emitNotification("item/agentMessage/delta", {
        threadId,
        turnId,
        itemId: "answer",
        delta,
      });
    f.codex.emitNotification("turn/completed", {
      threadId,
      turn: { id: turnId, status: "completed" },
    });
    await terminal;
    return store.latestPlan(id!)?.revision;
  }
  const review = ({ revisionId, hash }: PlanRevision) =>
    ({
      type: "plan.review",
      sessionId: id,
      hash,
      revisionId,
      decision: "approved",
    }) as const;
  const first = await propose(1, JSON.stringify(draft));
  assert(first);
  assert(!isCoraxCommand({ ...review(first), draft }));
  assert(
    !isCoraxCommand({
      type: "turn.send",
      sessionId: id,
      text: " /corax orchestrate ",
    }),
  );
  assert.equal(
    (await sendCommand(f, "wrong", { ...review(first), hash: "0".repeat(64) }))
      .error?.code,
    "stale_review",
  );
  assert(
    (
      await sendCommand(f, "revise", {
        ...review(first),
        decision: "revision_requested",
      })
    ).ok,
  );
  const second = await propose(
    2,
    JSON.stringify({ ...draft, summary: "revised" }),
  );
  assert(second);
  assert.equal(second.parentId, first.revisionId);
  assert.deepEqual(second.changes, ["~summary"]);
  assert(!(await sendCommand(f, "stale", review(first))).ok);
  assert(
    (
      await sendCommand(f, "reject", {
        ...review(second),
        decision: "rejected",
      })
    ).ok,
  );
  assert(!(await sendCommand(f, "repeat", review(second))).ok);
  const third = await propose(3, JSON.stringify(draft));
  assert(third);
  for (let i = 0; i < 2; i++)
    assert((await sendCommand(f, "approve", review(third))).ok);
  assert.equal(store.latestPlan(id)?.review?.decision, "approved");
  assert.equal(
    await propose(4, JSON.stringify({ ...draft, extra: true })),
    undefined,
  );
  assert(!(await sendCommand(f, "invalid", review(third))).ok);
  const events = store.listEvents(id, 0).events;
  assert.deepEqual(
    events
      .filter((e) => e.type === "plan.reviewed")
      .map((e) => (e.payload.review as { decision: string }).decision),
    ["revision_requested", "rejected", "approved"],
  );
  assert(!events.some((e) => e.type === "message.delta"));
  assert.equal(f.codex.turnStarts, 4);
  assert.deepEqual(readdirSync(f.workspace), [".corax"]);
});
