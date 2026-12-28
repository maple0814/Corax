import assert from "node:assert/strict";
import { defaultPolicy, isCoraxEvent, isRunFact } from "@corax/protocol";
import type { SqliteStore } from "../../src/persistence/sqlite-store.js";
import { read } from "./executor-choice.js";
import { client } from "./cold-processes.js";
import { waitForMessage, type Fixture } from "./runner-server.js";

// Only called by the detached test runner. No external process or workspace input.
export async function runMixedRetry(
  f: Fixture,
  store: SqliteStore,
  count: () => void,
) {
  const { codex, socket } = f;
  const send = client(socket);
  const calls: string[] = [];
  Object.assign(codex, {
    providerInstanceId: "codex:" + "ab".repeat(16),
    threadModel: () => "mock",
  });
  codex.generateCandidate = async (prompt, _model, signal, bound) => {
    count();
    const step = prompt.includes('"stepId":"guard"') ? "guard" : "notify";
    assert(prompt.includes(`"stepId":"${step}"`));
    const name = step + (calls.filter((x) => x.startsWith(step)).length + 1);
    calls.push(name);
    bound?.({ nativeThread: name, nativeTurn: "worker-turn" });
    if (name === "guard1")
      await new Promise<never>((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      });
    return JSON.stringify({ summary: "PRIVATE_WORKER_OUTPUT", files: [] });
  };
  assert(
    (
      await send({
        type: "policy.set",
        policy: {
          ...defaultPolicy,
          mode: "manual",
          parallel: 2,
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
  const { turnId } = await send({
    type: "turn.send",
    historySource: "corax",
    sessionId,
    messageId: "proposal",
    text: "/corax orchestrate inspect payment callback",
  });
  assert(turnId);
  const threadId = store.bindings.latest(sessionId)!.nativeId;
  const done = waitForMessage(
    socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "turn.completed",
  );
  const steps = [
    { ...read, stepId: "later", dependsOn: ["guard"] },
    { ...read, stepId: "guard", retryPolicy: { maxRetries: 1 } },
    { ...read, stepId: "notify" },
  ];
  codex.emitNotification("item/agentMessage/delta", {
    threadId,
    turnId,
    itemId: "draft",
    delta: JSON.stringify({ summary: "inspect", risks: [], steps }),
  });
  codex.emitNotification("turn/completed", {
    threadId,
    turn: { id: turnId, status: "completed" },
  });
  await done;
  const { revisionId, hash } = store.latestPlan(sessionId)!.revision;
  const scope = { sessionId, revisionId, hash };
  assert(!(await send({ ...scope, type: "run.start" })).ok);
  assert(
    (await send({ ...scope, type: "plan.review", decision: "approved" })).ok,
  );
  assert.deepEqual(calls, []);
  const wait = (stepId: string, state: string) =>
    waitForMessage(
      socket,
      (m) =>
        isCoraxEvent(m.event) &&
        m.event.type === "run.fact" &&
        m.event.payload.stepId === stepId &&
        m.event.payload.state === state,
    );
  const [{ event }, , started] = await Promise.all([
    wait("guard", "bound"),
    wait("notify", "succeeded"),
    send({ ...scope, type: "run.start" }),
  ]);
  assert(started.ok && isCoraxEvent(event) && isRunFact(event.payload));
  assert.deepEqual(calls.sort(), ["guard1", "notify1"]);
  const stopped = waitForMessage(
    socket,
    (m) => isCoraxEvent(m.event) && m.event.type === "workflow.graph",
  );
  const result = await send({
    ...scope,
    type: "attempt.retry",
    runId: event.payload.runId,
    stepId: "guard",
    attempt: 1,
  });
  assert(result.ok, result.error?.code);
  await stopped;
  throw new Error("retry_fault_not_reached");
}
