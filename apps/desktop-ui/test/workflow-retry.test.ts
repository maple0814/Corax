import assert from "node:assert/strict";
import test from "node:test";
import {
  consistentAttempts,
  type CoraxEvent,
  type RunFact,
  type WorkflowGraph,
} from "@corax/protocol";
import { translate } from "../src/i18n/index.js";
import { projectAgents } from "../src/features/workbench/agent-projection.js";
import { projectFlow } from "../src/features/workbench/workflow-projection.js";
import {
  workflowAttemptLabel,
  workflowAttempts,
} from "../src/features/workbench/workflow-attempts.js";
import { retryFixture } from "./workflow-retry-fixture.js";

function project(state: ReturnType<typeof retryFixture>) {
  return projectFlow(
    state.plans![0],
    state.facts!,
    state.workflows?.[0],
    state.instances,
  );
}

test("live, final and replayed evidence separates a retry from the sibling and next attempt", () => {
  const waiting = project(retryFixture(8));
  assert.equal(waiting.phase, "live");
  assert.deepEqual(
    waiting.nodes[0].attempts.map((x) => x.target),
    [{ key: "run:a:1" }, "unbound"],
  );
  for (const n of [9, 12]) {
    const state = retryFixture(n);
    const flow = project(state);
    assert.equal(flow.phase, n === 9 ? "live" : "final");
    assert.deepEqual(
      flow.nodes[0].attempts.map((x) => [x.number, x.evidence, x.target]),
      [
        [1, 7, { key: "run:a:1" }],
        [2, n === 9 ? 9 : 11, { key: "run:a:2" }],
      ],
    );
    assert.deepEqual(
      flow.nodes[1].attempts.map((x) => x.target),
      [{ key: "run:b:1" }],
    );
    assert.deepEqual(
      flow.nodes[0].attempts[0].facts.map((x) => x.index),
      [2, 3, 6, 7],
    );
    assert.deepEqual(project(retryFixture(n)), flow);
    const first = state.instances!.find((x) => x.key === "run:a:1")!;
    const others = state.instances!.filter((x) => x !== first);
    for (const bad of [
      [],
      [first, first],
      [{ ...first, turn: "two" }],
      [{ ...first, fact: { ...first.fact!, revisionId: "other" } }],
      [{ ...first, key: "run:b:1" }],
    ]) {
      const next = project({ ...state, instances: [...others, ...bad] });
      assert.equal(next.nodes[0].attempts[0].target, "unavailable");
      assert.deepEqual(next.nodes[0].attempts[1].target, { key: "run:a:2" });
    }
  }
});

test("forged retry references, executor identity, missing approval or out-of-order evidence disable navigation", () => {
  for (const change of [
    "wrong index",
    "missing retry",
    "duplicate retry",
    "sibling",
    "version",
    "model",
    "order",
    "unapproved",
    "restart",
  ]) {
    const state = retryFixture();
    const node = state.workflows![0].nodes[0];
    const facts = state.facts!;
    if (change === "wrong index") node.retries = [6];
    if (change === "missing retry") node.retries = [];
    if (change === "duplicate retry") node.retries = [7, 7];
    if (change === "sibling") node.evidence = 10;
    if (change === "version") facts[2].identity = "v2";
    if (change === "model") node.model = "other";
    if (change === "order") [facts[5], facts[6]] = [facts[6], facts[5]];
    if (change === "unapproved") delete state.plans![0].review;
    if (change === "restart") {
      state.workflows = [];
      facts[11].state = "started";
    }
    const flow = project(state);
    assert.equal(flow.phase, "incomplete", change);
    assert.ok(
      !flow.final && flow.nodes.every((n) => !n.attempts.length),
      change,
    );
  }
});

test("a sibling or retry cannot reuse a native call in live or recovered workflow evidence", () => {
  for (const [index, through] of [
    [4, 5],
    [4, 12],
    [8, 9],
    [8, 12],
  ]) {
    const state = retryFixture(through);
    const facts = state.facts!;
    facts[index].nativeThread = facts[2].nativeThread;
    facts[index].nativeTurn = facts[2].nativeTurn;
    const flow = project(state);
    assert.equal(flow.phase, "incomplete");
    assert(!flow.final && flow.nodes.every((node) => !node.attempts.length));
    assert.equal(project(retryFixture()).phase, "final");
  }
});

test("a local check needs a dispatch and an API attempt needs its exact call receipt", () => {
  const state = retryFixture(3);
  const item = state.instances!.find((x) => x.thread === "first")!;
  const dispatch = { ...state.facts![1], harness: "checksum" };
  const local = {
    ...item,
    role: "local" as const,
    fact: dispatch,
    thread: undefined,
    turn: undefined,
  };
  assert.deepEqual(workflowAttempts([dispatch], [local], false)[0].target, {
    key: item.key,
  });
  assert.equal(
    workflowAttempts([{ ...dispatch, state: "failed" }], [local], false)[0]
      .target,
    "unbound",
  );
  const api = { ...dispatch, harness: "api" };
  const bound = { ...api, index: 3, state: "bound" as const, callId: "call-1" };
  const row = {
    ...item,
    api: true,
    thread: "call-1",
    turn: undefined,
    fact: bound,
  };
  assert.deepEqual(workflowAttempts([api, bound], [row], false)[0].target, {
    key: row.key,
  });
  assert.equal(
    workflowAttempts([api, bound], [{ ...row, thread: "call-2" }], false)[0]
      .target,
    "unavailable",
  );
});

test("a restarted run marks an API binding for review and keeps its call ID", () => {
  const state = retryFixture(0);
  const completeFixture = retryFixture();
  const view = state.plans![0];
  const original = completeFixture.facts!;
  const started = original[0];
  const bound: RunFact = {
    runId: started.runId,
    revisionId: started.revisionId,
    hash: started.hash,
    index: 3,
    state: "bound",
    stepId: "a",
    attempt: 1,
    model: "same",
    harness: "api",
    callId: "call-1",
    identity: "v1",
  };
  const dispatch: RunFact = {
    ...bound,
    index: 2,
    state: "dispatch",
    callId: undefined,
  };
  const interrupted: RunFact = {
    runId: started.runId,
    revisionId: started.revisionId,
    hash: started.hash,
    index: 4,
    state: "interrupted",
    detail: "runner_restart",
  };
  const facts = [started, dispatch, bound, interrupted];
  state.facts = facts;
  view.revision.executors![0].harness = "api";

  const currentGraph = completeFixture.workflows![0];
  const graph: WorkflowGraph = {
    ...currentGraph,
    status: "interrupted",
    nodes: currentGraph.nodes.map((node) => ({
      ...node,
      harness: "api",
      ...(node.stepId === "a"
        ? { state: "interrupted" as const, evidence: 3 }
        : { state: "skipped" as const, evidence: 0, ms: 0 }),
      retries: [],
    })),
  };
  state.workflows = [graph];
  let instances = state.instances;
  for (const [index, payload] of facts.entries()) {
    const event = {
      version: 1,
      type: "run.fact",
      sessionId: "s",
      threadId: "root",
      eventId: `api-restart-${index + 1}`,
      seq: index + 2,
      occurredAt: "2026-12-27T00:00:00.000Z",
      payload,
    } satisfies CoraxEvent;
    instances = projectAgents({ ...state, instances }, event);
  }
  state.instances = instances;

  const flow = project(state);
  const attempt = flow.nodes[0].attempts[0];
  assert.equal(flow.phase, "final");
  assert.deepEqual(attempt.target, { key: "run:a:1" });
  assert.deepEqual(attempt.unknownApiOutcome, {
    callId: "call-1",
    interruptedAt: 4,
  });
  for (const [language, expected] of [
    ["zh-CN", "API 结果待核对 · 请求 call-1"],
    ["en-US", "API outcome needs review · request call-1"],
  ] as const) {
    const t = (key: Parameters<typeof translate>[1]) =>
      translate(language, key);
    assert.equal(workflowAttemptLabel(t, attempt), expected);
  }
});

test("a late binding cannot undo a stop, and an API success cannot replace today's call receipt", () => {
  const state = retryFixture(3);
  const facts = state.facts!;
  const dispatch = facts[1];
  facts[2].index = 4;
  facts.splice(2, 0, {
    ...dispatch,
    index: 3,
    state: "stopping",
    detail: "stop_requested",
  });
  const attempt = project(state).nodes[0].attempts[0];
  assert.equal(attempt.status, "stopping");
  assert.equal(attempt.evidence, 4);
  const steps = state.plans![0].revision.draft.steps;
  const old = { ...dispatch, harness: "api" };
  const success: RunFact = { ...old, state: "succeeded", index: 3 };
  const current = { ...old, inputs: [] };
  assert(consistentAttempts(steps, [old, success]));
  assert(!consistentAttempts(steps, [current, success]));
  assert(
    consistentAttempts(steps, [
      current,
      { ...old, index: 3, state: "bound", callId: "call" },
      { ...success, index: 4 },
    ]),
  );
});

test("terminal artifacts must point at their actual intent or creation, not a dispatch or superseded evidence", () => {
  const state = retryFixture();
  const step = state.plans![0].revision.draft.steps[0];
  const file = { file: "output.js", sha256: "c".repeat(64) };
  step.allowedCapabilities = ["create"];
  step.workspaceScope = [file.file];
  step.expectedArtifacts = [file.file];
  const facts = state.facts!;
  const success = facts[10];
  const graph = state.workflows![0];
  const node = graph.nodes[0];
  facts[10] = { ...success, ...file, state: "intent" };
  facts[11].state = "interrupted";
  graph.status = "interrupted";
  node.state = "interrupted";
  const proof = {
    ...file,
    stepId: "a",
    index: 11,
    action: "unconfirmed" as const,
  };
  graph.artifacts = [proof];
  assert.equal(project(state).phase, "final");
  for (const bad of [
    [],
    [{ ...proof, index: 8 }],
    [{ ...proof, sha256: "d".repeat(64) }],
    [{ ...proof, stepId: "b" }],
    [proof, proof],
  ]) {
    graph.artifacts = bad;
    assert.equal(project(state).phase, "incomplete");
  }
  facts.splice(
    11,
    1,
    { ...success, ...file, index: 12, state: "created", identity: "file" },
    { ...success, index: 13 },
    { ...facts[0], index: 14, state: "completed" },
  );
  node.evidence = 13;
  node.state = "succeeded";
  graph.status = "completed";
  graph.artifacts = [proof];
  assert.equal(project(state).phase, "incomplete");
  graph.artifacts = [{ ...proof, index: 12, action: "created" }];
  assert.equal(project(state).phase, "final");
});
