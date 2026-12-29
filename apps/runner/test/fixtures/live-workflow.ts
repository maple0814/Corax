import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import {
  defaultPolicy,
  isCoraxEvent,
  isWorkflowGraph,
  type CoraxEvent,
} from "@corax/protocol";
import type { SqliteStore } from "../../src/persistence/sqlite-store.js";
import { openFixture, waitForMessage } from "./runner-server.js";
import { client } from "./cold-processes.js";
import { referencePrompt } from "../../src/context/turn-input.js";

// Deliberately absent input: the real checksum executor fails before reading a file.
const draft = {
  summary: "PRIVATE_PLAN",
  risks: [],
  steps: [
    {
      stepId: "verify",
      title: "PRIVATE_TITLE",
      description: "PRIVATE_DETAILS",
      dependsOn: [],
      executorProfileId: "checksum",
      allowedCapabilities: ["read"],
      workspaceScope: ["PRIVATE_MISSING.txt"],
      expectedArtifacts: [],
      acceptanceCriteria: ["digest"],
      timeout: 5,
      retryPolicy: { maxRetries: 0 },
    },
  ],
};

export async function liveRun(
  t: TestContext,
  beforeRun = false,
  providers?: Parameters<typeof openFixture>[1],
) {
  let store!: SqliteStore;
  const f = await openFixture((s) => {
    store = s;
  }, providers);
  t.after(f.close);
  const { codex, socket } = f;
  const send = client(socket);
  const prompts: string[] = [];
  const original = codex.startTurn.bind(codex);
  codex.startTurn = async (...args) => {
    prompts.push(referencePrompt(args[1]!, args[4] ?? {}));
    return original(...args);
  };
  Object.assign(codex, {
    providerInstanceId: "codex:" + "ab".repeat(16),
    threadModel: () => "mock",
    nativeCompact: true,
    startCompact: async () => {},
    acceptCompact: () => {},
  });
  codex.models = [{ id: "mock", name: "Mock", isDefault: true, efforts: [] }];
  assert(
    (
      await send({
        type: "policy.set",
        policy: {
          ...defaultPolicy,
          mode: "manual",
          participation: "coordinate",
          report: "manual",
        },
      })
    ).ok,
  );
  const { sessionId } = await send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId);
  const local = { sessionId, historySource: "corax" as const };
  const message = (text: string) => ({
    ...local,
    type: "turn.send" as const,
    text,
    messageId: randomUUID(),
  });
  const wait = (type: CoraxEvent["type"]) =>
    waitForMessage(
      socket,
      (m) =>
        isCoraxEvent(m.event) &&
        m.event.sessionId === sessionId &&
        m.event.type === type,
    );
  const first = await send(message("/corax orchestrate verify digest"));
  assert(first.turnId, JSON.stringify(first.error));
  const threadId = store.bindings.latest(sessionId)!.nativeId;
  const finish = async (turnId: string) => {
    const done = wait("turn.completed");
    codex.emitNotification("turn/completed", {
      threadId: store.bindings.latest(local.sessionId)!.nativeId,
      turn: { id: turnId, status: "completed" },
    });
    await done;
  };
  codex.emitNotification("item/agentMessage/delta", {
    threadId,
    turnId: first.turnId,
    itemId: "draft",
    delta: JSON.stringify(draft),
  });
  await finish(first.turnId);
  if (beforeRun) {
    const ordinary = await send(message("ordinary before approval"));
    assert(ordinary.turnId);
    await finish(ordinary.turnId);
  }
  const { revisionId, hash } = store.latestPlan(sessionId)!.revision;
  const scope = { sessionId, revisionId, hash };
  assert(
    (await send({ ...scope, type: "plan.review", decision: "approved" })).ok,
  );
  const graph = wait("workflow.graph");
  const [started, frame] = await Promise.all([
    send({ ...scope, type: "run.start" }),
    graph,
  ]);
  assert(
    started.ok &&
      isCoraxEvent(frame.event) &&
      isWorkflowGraph(frame.event.payload),
  );
  const receipt = frame.event;
  assert.equal(receipt.payload.status, "failed");
  return {
    send,
    wait,
    finish,
    message,
    store,
    codex,
    prompts,
    threadId,
    receipt,
    local,
  };
}
