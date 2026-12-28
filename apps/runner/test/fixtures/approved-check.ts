import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  defaultPolicy,
  isCoraxEvent,
  type reportModes,
  type PlanStep,
} from "@corax/protocol";
import { type Fixture, sendCommand, waitForMessage } from "./runner-server.js";
import type { SqliteStore } from "../../src/persistence/sqlite-store.js";
export async function approvedCheck(
  f: Fixture,
  store: SqliteStore,
  report: (typeof reportModes)[number],
) {
  writeFileSync(
    join(f.workspace, "service.ts"),
    "function charge(){ return privateMarker(); }",
  );
  return approvedSteps(f, store, report, [
    {
      stepId: "verify",
      title: "check",
      description: "check",
      allowedCapabilities: ["read"],
      acceptanceCriteria: ["checksum"],
      dependsOn: [],
      workspaceScope: ["service.ts"],
      expectedArtifacts: [],
      executorProfileId: "checksum",
      timeout: 5,
      retryPolicy: { maxRetries: 0 },
    },
  ]);
}

export async function approvedSteps(
  f: Fixture,
  store: SqliteStore,
  report: (typeof reportModes)[number],
  steps: PlanStep[],
) {
  f.codex.models = [{ id: "mock", isDefault: true, name: "Test", efforts: [] }];
  const summary = steps.map((step) => step.stepId).join(" then ");
  assert(
    (
      await sendCommand(f, "settings", {
        type: "policy.set",
        policy: { ...defaultPolicy, report },
      })
    ).ok,
  );
  const { sessionId, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(sessionId && threadId);
  const { turnId } = await sendCommand(f, "ask", {
    type: "turn.send",
    sessionId,
    text: `/corax orchestrate ${summary}`,
    selection: { id: "mock" },
  });
  const done = waitForMessage(
    f.socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
  );
  f.codex.emitNotification("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "i",
    delta: JSON.stringify({ summary, steps, risks: [] }),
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
  return scope;
}
