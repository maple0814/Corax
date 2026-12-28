import assert from "node:assert/strict";
import test from "node:test";
import { defaultPolicy } from "@corax/protocol";
import type { CodexAppServerPort } from "../src/codex/app-server.js";
import { setup } from "./fixtures/continuity.js";
import { write } from "./fixtures/executor-choice.js";

test("switching the accepted local planner blocks reassignment and start until a new proposal", async (t) => {
  const f = setup();
  t.after(f.cleanup);
  const port: CodexAppServerPort = f.agent;
  f.agent.models = ["first", "next"].map((id) => ({
    id,
    name: id,
    efforts: [],
    isDefault: id === "first",
  }));
  let accepted = "first";
  let carrier: string | undefined;
  let calls = 0;
  port.threadModel = (thread) =>
    !carrier || thread === carrier ? accepted : "first";
  port.generateInThread = port.generateCandidate = async () => {
    calls++;
    throw new Error("unexpected_dispatch");
  };
  const r = f.launch();
  t.after(r.close);
  assert(
    (
      await r.send({
        type: "policy.set",
        policy: {
          ...defaultPolicy,
          mode: "manual",
          participation: "adaptive",
          report: "manual",
        },
      })
    ).ok,
  );
  const { sessionId, threadId } = await r.send({
    type: "session.create",
    historySource: "corax",
  });
  assert(sessionId && threadId);
  const send = {
    type: "turn.send",
    sessionId,
    historySource: "corax",
  } as const;
  const propose = async () => {
    const result = await r.send({
      ...send,
      text: "@executor create",
      executor: "first",
      selection: { id: accepted },
    });
    assert(result.turnId, result.error?.code);
    carrier = r.store.bindings.latest(sessionId)!.nativeId;
    assert(carrier && carrier !== threadId);
    r.notify("item/agentMessage/delta", {
      threadId: carrier,
      turnId: result.turnId,
      itemId: "i",
      delta: JSON.stringify({ summary: "create", risks: [], steps: [write] }),
    });
    r.finish(carrier, result.turnId);
    const view = r.store.latestPlan(sessionId)!;
    assert.equal(view.revision.author, accepted);
    assert.equal(view.revision.executors?.[0].model, "first");
    assert.equal(view.review, undefined);
    const { revisionId, hash } = view.revision;
    const scope = { sessionId, revisionId, hash };
    assert(
      (await r.send({ ...scope, type: "plan.review", decision: "approved" }))
        .ok,
    );
    return scope;
  };
  const old = await propose();
  const switched = await r.send({
    ...send,
    text: "continue",
    selection: { id: "next" },
  });
  assert(switched.turnId && carrier, switched.error?.code);
  accepted = "next";
  r.finish(carrier, switched.turnId);
  assert.equal(
    (
      await r.send({
        ...old,
        type: "plan.adjust",
        stepId: "write",
        dependsOn: [],
        executor: "main",
      })
    ).error?.code,
    "stale_review",
  );
  assert.equal(r.store.latestPlan(sessionId)?.revision.hash, old.hash);
  assert.equal(
    (await r.send({ ...old, type: "run.start" })).error?.code,
    "run_refused",
  );
  assert.equal(r.store.hasRun(sessionId, old.revisionId), false);
  const next = await propose();
  assert.notEqual(old.revisionId, next.revisionId);
  assert.equal(f.agent.threadStarts, 1);
  assert.equal(f.agent.resumes.length, 0);
  assert.equal(calls, 0);
});
