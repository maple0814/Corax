import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import {
  defaultPolicy,
  isCoraxEvent,
  isRunFact,
  type PlanStep,
} from "@corax/protocol";
import { openFixture, sendCommand, waitForMessage } from "./runner-server.js";
import type { CodexAppServerPort } from "../../src/codex/app-server.js";
import type { SqliteStore } from "../../src/persistence/sqlite-store.js";
export const read: PlanStep = {
  stepId: "read",
  title: "Analyze",
  description: "Check",
  allowedCapabilities: ["read"],
  acceptanceCriteria: ["ok"],
  dependsOn: [],
  workspaceScope: [],
  expectedArtifacts: [],
  executorProfileId: "codex",
  timeout: 5,
  retryPolicy: { maxRetries: 0 },
};
export const write: PlanStep = {
  ...read,
  stepId: "write",
  title: "write",
  allowedCapabilities: ["create"],
  workspaceScope: ["task.txt"],
  expectedArtifacts: ["task.txt"],
};
export const verify: PlanStep = {
  ...read,
  stepId: "verify",
  dependsOn: ["write"],
  workspaceScope: ["task.txt"],
  executorProfileId: "checksum",
};
export async function setup(
  t: TestContext,
  hasMain = true,
  providerInstanceId?: string,
  history: "project" | "external" = "project",
) {
  let store!: SqliteStore;
  const f = await openFixture(
    (s) => {
      store = s;
    },
    undefined,
    history,
  );
  t.after(f.close);
  if (providerInstanceId) Object.assign(f.codex, { providerInstanceId });
  f.codex.models = ["default", "chosen"].map((id) => ({
    id,
    isDefault: id === "default",
    name: id,
    efforts: [],
  }));
  const policy = {
    ...defaultPolicy,
    mode: "suggest" as const,
    participation: "selfFirst" as const,
    report: "manual" as const,
  };
  assert((await sendCommand(f, "policy", { type: "policy.set", policy })).ok);
  const { sessionId: id, threadId } = await sendCommand(f, "new", {
    type: "session.create",
  });
  assert(id && threadId);
  const sessionId = id;
  const calls: string[] = [];
  const respond = (actor: string, prompt: string) => {
    const step = (
      JSON.parse(prompt.slice(prompt.indexOf("\n") + 1)) as { step: PlanStep }
    ).step;
    calls.push(actor + ":" + step.stepId);
    return JSON.stringify({
      summary: "ok",
      files: step.expectedArtifacts.map((path) => ({ path, text: actor })),
    });
  };
  const port: CodexAppServerPort = f.codex;
  if (hasMain)
    port.generateInThread = async (thread, prompt, model, _signal, bound) => {
      assert.equal(thread, threadId);
      assert.equal(model, "default");
      bound?.({ nativeThread: thread, nativeTurn: "mt" });
      return respond("main", prompt);
    };
  port.generateCandidate = async (prompt, model, _signal, bound) => {
    bound?.({ nativeThread: "worker-" + calls.length, nativeTurn: "wt" });
    return respond(model, prompt);
  };
  let serial = 0;
  const wait = (type: string) =>
    waitForMessage(
      f.socket,
      (m) => isCoraxEvent(m.event) && m.event.type === type,
    );
  const send = (text: string, executor?: string) =>
    sendCommand(f, "request" + ++serial, {
      type: "turn.send",
      sessionId,
      text,
      executor,
    });
  const propose = async (
    text: string,
    steps: PlanStep[],
    executor?: string,
  ) => {
    const result = await send(text, executor);
    assert(result.turnId, result.error?.code);
    const turnId = result.turnId,
      done = wait("turn.completed");
    f.codex.emitNotification("item/agentMessage/delta", {
      threadId,
      turnId,
      itemId: "i",
      delta: JSON.stringify({ summary: "test", steps, risks: [] }),
    });
    f.codex.emitNotification("turn/completed", {
      threadId,
      turn: { id: turnId, status: "completed" },
    });
    await done;
    return store.latestPlan(sessionId)?.revision;
  };
  const run = async () => {
    const { revisionId, hash } = store.latestPlan(sessionId)!.revision;
    const scope = { sessionId, revisionId, hash };
    assert(
      !(await sendCommand(f, "early", { ...scope, type: "run.start" })).ok,
    );
    assert.deepEqual(calls, []);
    assert.deepEqual(readdirSync(f.workspace), [".corax"]);
    assert(
      (
        await sendCommand(f, "approve", {
          ...scope,
          type: "plan.review",
          decision: "approved",
        })
      ).ok,
    );
    const done = wait("workflow.graph");
    assert((await sendCommand(f, "run", { ...scope, type: "run.start" })).ok);
    await done;
    const facts = store
      .listEvents(sessionId, 0)
      .events.filter((e) => e.type === "run.fact")
      .map((e) => e.payload)
      .filter(isRunFact);
    assert.equal(facts.at(-1)?.state, "completed");
    return facts
      .filter((e) => e.state === "bound" && e.nativeThread)
      .map((e) => e.nativeThread);
  };
  return { f, store, sessionId, threadId, calls, send, propose, run, port };
}
