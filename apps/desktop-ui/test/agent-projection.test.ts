import test from "node:test";
import assert from "node:assert/strict";
import { projectAgents } from "../src/features/workbench/agent-projection.js";
import { nativeFlow } from "../src/features/workbench/native-flow.js";
import {
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-state.js";
import {
  defaultPolicy,
  type CoraxEvent,
  type PlanStep,
  type RunFact,
} from "@corax/protocol";
import { conversationReducer } from "../src/app/conversation-reducer.js";
import { retryFixture } from "./workflow-retry-fixture.js";
import {
  instanceTree,
  visibleWindow,
} from "../src/features/workbench/instance-tree.js";
const step: PlanStep = {
  stepId: "a",
  title: "read",
  description: "read",
  dependsOn: [],
  executorProfileId: "codex",
  workspaceScope: [],
  expectedArtifacts: [],
  allowedCapabilities: ["read"],
  acceptanceCriteria: ["check"],
  timeout: 10,
  retryPolicy: { maxRetries: 1 },
};
export function workflowFixture() {
  const hash = "0".repeat(64);
  const base = { workspace: "test", sessionId: "s", revisionId: "r", hash };
  const state: ConversationUiState = {
    ...initialConversationState,
    sessionId: "s",
    plans: [
      {
        revision: {
          ...base,
          createdAt: "2026-12-23T00:00:00Z",
          changes: [],
          parentId: null,
          author: "mock",
          executors: [
            {
              id: "codex",
              provider: "fixture",
              model: "same",
              harness: "codex",
              version: "unknown",
            },
          ],
          draft: {
            summary: "test",
            risks: [],
            steps: [step, { ...step, stepId: "b" }],
          },
        },
        review: {
          ...base,
          actor: "local_user",
          at: "2026-12-23T00:00:00Z",
          bindings: hash,
          decision: "approved",
        },
      },
    ],
  };
  return state;
}
test("only a newly projected live run of an approved revision requests the monitor", () => {
  const fixture = workflowFixture();
  const start = (
    state: ConversationUiState,
    live = true,
    runId = "run",
    hash = "0".repeat(64),
    revisionId = "r",
  ) => {
    const seq = state.lastSequence + 1;
    return conversationReducer(state, {
      type: "runner_event",
      live,
      event: {
        version: 1,
        type: "run.fact",
        sessionId: "s",
        threadId: "t",
        seq,
        eventId: `e${seq}`,
        occurredAt: new Date().toISOString(),
        payload: { state: "started", index: 1, runId, revisionId, hash },
      },
    });
  };
  const replayed = start(fixture, false);
  assert.equal(replayed.instances?.length, 2);
  for (const result of [
    replayed,
    start(replayed),
    start({ ...fixture, historyReadOnly: true }),
    start({ ...fixture, plans: [] }),
    start(fixture, true, "run", "1".repeat(64)),
  ])
    assert.equal(result.monitorNotice, undefined);
  const live = start(fixture);
  assert.deepEqual(live.monitorNotice, { eventId: "e1", kind: "run" });
  assert.equal(start(live).monitorNotice, live.monitorNotice);
  assert.equal(start(live, true, "another").monitorNotice, live.monitorNotice);
  const closed = conversationReducer(live, {
    type: "runner_event",
    event: {
      version: 1,
      type: "run.fact",
      sessionId: "s",
      threadId: "t",
      seq: 2,
      eventId: "e2",
      occurredAt: new Date().toISOString(),
      payload: { ...live.facts![0], state: "cancelled", index: 2 },
    },
  });
  const approved = workflowFixture().plans![0];
  approved.revision.revisionId = approved.review!.revisionId = "next";
  approved.revision.hash = approved.review!.hash = "2".repeat(64);
  const next = start(
    { ...closed, plans: [...closed.plans!, approved] },
    true,
    "another",
    approved.revision.hash,
    "next",
  );
  assert.deepEqual(next.monitorNotice, { eventId: "e3", kind: "run" });
  assert(!conversationReducer(live, { type: "reset" }).monitorNotice);
});

for (const status of ["interrupted", "failed", "closed"] as const) {
  test(`a ${status} session marks live instances for sidebar reconciliation`, () => {
    const started: CoraxEvent = {
      version: 1,
      type: "turn.started",
      sessionId: "s",
      threadId: "main",
      turnId: "root",
      seq: 1,
      eventId: "started",
      occurredAt: "2026-12-27T00:00:00.000Z",
      payload: { source: "native", nativeThread: "main", model: "same" },
    };
    const state: ConversationUiState = {
      ...initialConversationState,
      sessionId: "s",
      threadId: "main",
      instances: projectAgents(initialConversationState, started),
    };
    const rows = projectAgents(state, {
      version: 1,
      type: "session.status",
      sessionId: "s",
      threadId: "main",
      seq: 2,
      eventId: status,
      occurredAt: "2026-12-27T00:00:01.000Z",
      payload: {
        status,
        reason: status === "interrupted" ? "runner_restart" : "runner_terminal",
      },
    });
    assert.equal(rows?.length, 1);
    assert.equal(rows?.[0]?.state, "unknown");
    assert.equal(rows?.[0]?.end, "2026-12-27T00:00:01.000Z");
    assert.equal(rows?.[0]?.reconciliationRequired, true);
  });
}

test("an out-of-order usage cannot revive a percentage after compaction", () => {
  let state: ConversationUiState = initialConversationState;
  const apply = (
    seq: number,
    type: CoraxEvent["type"],
    payload: Record<string, unknown>,
  ) => {
    state = {
      ...state,
      instances: projectAgents(state, {
        version: 1,
        type,
        payload,
        sessionId: "s",
        threadId: "main",
        turnId: "root",
        seq,
        eventId: `e${seq}`,
        occurredAt: new Date(seq * 1000).toISOString(),
      }),
    };
  };
  apply(1, "turn.started", {
    source: "native",
    nativeThread: "main",
    model: "same",
  });
  const child = {
    version: 1,
    kind: "child",
    nativeThread: "child",
    nativeTurn: "child-turn",
    model: "same",
    parent: "main",
    status: "running",
  };
  apply(2, "agent.observed", child);
  apply(3, "agent.observed", {
    version: 1,
    kind: "usage",
    nativeThread: "child",
    nativeTurn: "child-turn",
    usage: { input: 10, total: 20, window: 50 },
  });
  apply(4, "agent.observed", {
    version: 1,
    kind: "compacted",
    nativeThread: "child",
    nativeTurn: "child-turn",
  });
  const compacted = state.instances!.find((x) => x.thread === "child")!;
  assert.equal(visibleWindow(compacted, true), undefined);
  const stale = projectAgents(state, {
    version: 1,
    type: "agent.observed",
    payload: {
      version: 1,
      kind: "usage",
      nativeThread: "child",
      nativeTurn: "child-turn",
      usage: { input: 20, total: 30, window: 50 },
    },
    sessionId: "s",
    threadId: "main",
    turnId: "root",
    seq: 3,
    eventId: "stale",
    occurredAt: new Date(3000).toISOString(),
  });
  assert.deepEqual(stale, state.instances);
  const fresh = projectAgents(state, {
    version: 1,
    type: "agent.observed",
    payload: {
      version: 1,
      kind: "usage",
      nativeThread: "child",
      nativeTurn: "child-turn",
      usage: { input: 20, total: 30, window: 50 },
    },
    sessionId: "s",
    threadId: "main",
    turnId: "root",
    seq: 5,
    eventId: "fresh",
    occurredAt: new Date(5000).toISOString(),
  });
  assert.equal(
    visibleWindow(
      fresh!.find((x) => x.thread === "child")!,
      true,
    )?.percent,
    40,
  );
});

test("a newer usage event replaces a lower cumulative total, while an older sequence does not", () => {
  let state: ConversationUiState = initialConversationState;
  const apply = (seq: number, total: number) => {
    state = {
      ...state,
      instances: projectAgents(state, {
        version: 1,
        type: "agent.observed",
        payload: {
          version: 1,
          kind: "usage",
          nativeThread: "child",
          nativeTurn: "child-turn",
          usage: { input: total, total, window: 200 },
        },
        sessionId: "s",
        threadId: "main",
        turnId: "root",
        seq,
        eventId: `usage-${seq}`,
        occurredAt: new Date(seq * 1000).toISOString(),
      }),
    };
  };
  state = {
    ...state,
    instances: projectAgents(state, {
      version: 1,
      type: "turn.started",
      payload: {
        source: "native",
        nativeThread: "main",
        model: "same",
      },
      sessionId: "s",
      threadId: "main",
      turnId: "root",
      seq: 1,
      eventId: "start",
      occurredAt: new Date(1000).toISOString(),
    }),
  };
  state = {
    ...state,
    instances: projectAgents(state, {
      version: 1,
      type: "agent.observed",
      payload: {
        version: 1,
        kind: "child",
        nativeThread: "child",
        nativeTurn: "child-turn",
        parent: "main",
        model: "same",
        status: "running",
      },
      sessionId: "s",
      threadId: "main",
      turnId: "root",
      seq: 2,
      eventId: "child",
      occurredAt: new Date(2000).toISOString(),
    }),
  };
  apply(3, 100);
  apply(4, 90);
  const fresh = state.instances!.find((x) => x.thread === "child")!;
  assert.equal(fresh.observationSeq, 4);
  assert.equal(fresh.usage?.total, 90);
  assert.equal(visibleWindow(fresh, true)?.percent, 45);

  const before = state;
  apply(3, 110);
  assert.deepEqual(state, before);
});

for (const outcome of ["success", "detached", "unavailable", "legacy"] as const)
  test(`a reviewed reporter stays isolated from simultaneous chat: ${outcome}`, () => {
    const evidence = retryFixture();
    let state: ConversationUiState = {
      ...initialConversationState,
      sessionId: "s",
      plans: evidence.plans,
    };
    const rev = state.plans![0].revision;
    const reporter = { instanceId: `codex:${"1".repeat(32)}`, model: "audit" };
    if (outcome !== "legacy") {
      rev.policy = { ...defaultPolicy, reporter };
      rev.mainInstance = `${reporter.instanceId}:native`;
    }
    const base = { runId: "run", revisionId: rev.revisionId, hash: rev.hash };
    const bound = {
      ...base,
      version: 1,
      kind: "reporter",
      phase: "bound",
      model: "audit",
      nativeThread: "review",
      nativeTurn: "t",
    };
    const assessment = {
      ...base,
      model: "audit",
      result: "evidence_only",
      summary: "done",
    };
    let seq = 0;
    const emit = (
      type: CoraxEvent["type"],
      payload: Record<string, unknown>,
      turnId?: string,
    ) => {
      state = conversationReducer(state, {
        type: "runner_event",
        event: {
          version: 1,
          type,
          payload,
          sessionId: "s",
          threadId: "stream",
          turnId,
          seq: ++seq,
          eventId: `e${seq}`,
          occurredAt: new Date(seq * 1000).toISOString(),
        },
      });
    };
    const observe = (p: Record<string, unknown>) => emit("agent.observed", p);
    const assess = (p: Record<string, unknown>) => emit("workflow.assessed", p);
    emit(
      "turn.started",
      {
        source: "native",
        nativeThread: "chat",
        model: "audit",
        handoff: "private",
      },
      "next",
    );
    const main = state.instances![0];
    observe(bound);
    state.workflows = evidence.workflows;
    observe(bound);
    assert.equal(state.instances?.length, 1);
    state.facts = evidence.facts;
    for (const altered of [
      { nativeThread: "chat" },
      { nativeThread: "native" },
      { hash: "2".repeat(64) },
      { model: "other" },
    ])
      observe({ ...bound, ...altered });
    emit("agent.observed", bound, "next");
    assess(assessment);
    assert.equal(state.instances?.length, 1);
    assert.equal(state.assessments?.length ?? 0, 0);
    if (outcome === "unavailable" || outcome === "legacy") {
      assess(
        outcome === "legacy"
          ? { ...assessment, model: rev.author }
          : { ...assessment, result: "unavailable", summary: null },
      );
      observe(bound);
      assert.equal(state.assessments?.length, 1);
      assert.equal(state.instances?.length, 1);
      return;
    }
    observe(bound);
    observe({ ...bound, nativeThread: "duplicate" });
    const row = () => state.instances!.find((x) => x.role === "reporter")!;
    assert.equal(instanceTree(state.instances!).depth.get(row().key), 0);
    assert.equal(row().state, "running");
    assert(!row().fact && !row().context && !row().handoff);
    const sample = {
      ...bound,
      phase: "usage",
      usage: { input: 10, total: 20, window: 50 },
    };
    observe({ ...sample, nativeTurn: "foreign" });
    observe({ ...sample, nativeThread: "chat" });
    assert.equal(row().usage, undefined);
    observe(sample);
    assert.equal(visibleWindow(row(), true)?.percent, 20);
    observe({ ...bound, phase: "compacted" });
    observe(sample);
    // A newer Corax event is authoritative even when the upstream cumulative
    // total repeats after compaction. The reporter must recover its reading.
    assert.equal(visibleWindow(row(), true)?.percent, 20);
    observe({ ...bound, phase: "compacted" });
    observe({ ...sample, usage: { ...sample.usage, total: 10 } });
    assert.equal(visibleWindow(row(), true)?.percent, 20);
    observe({ ...sample, usage: { ...sample.usage, total: 30 } });
    const stale = projectAgents(state, {
      version: 1,
      sessionId: "s",
      threadId: "stream",
      type: "agent.observed",
      seq: seq - 2,
      eventId: "late-boundary",
      occurredAt: new Date((seq - 2) * 1000).toISOString(),
      payload: { ...bound, phase: "compacted" },
    });
    assert.deepEqual(stale, state.instances);
    assert.equal(visibleWindow(row(), true)?.percent, 20);
    for (const altered of [
      { hash: "3".repeat(64) },
      { revisionId: "other" },
      { model: "other" },
    ])
      assess({ ...assessment, ...altered });
    assert.equal(row().state, "running");
    if (outcome === "detached") observe({ ...bound, phase: "detached" });
    assess(assessment);
    assess({ ...assessment, summary: "late" });
    observe({ ...bound, phase: "compacted" });
    assert.equal(row().usage?.total, 30);
    assert.equal(row().state, outcome === "detached" ? "unknown" : "completed");
    assert.equal(row().output, outcome === "detached" ? undefined : "done");
    assert.equal(
      state.assessments?.length ?? 0,
      outcome === "detached" ? 0 : 1,
    );
    assert.equal(state.instances?.length, 2);
    assert.equal(state.instances?.[0], main);
    assert.equal(state.turnId, "next");
    assert.equal(state.turnStatus, "running");
  });
test("dispatch is not a running binding, two identical models keep separate attempts and recovery closes pending rows", () => {
  const state = workflowFixture();
  let index = 0;
  function apply(f: Pick<RunFact, "state"> & Partial<RunFact>) {
    const payload = {
      hash: "0".repeat(64),
      revisionId: "r",
      runId: "run",
      index: ++index,
      ...f,
    };
    state.instances = projectAgents(state, {
      version: 1,
      type: "run.fact",
      sessionId: "s",
      eventId: "e" + index,
      seq: index,
      occurredAt: new Date().toISOString(),
      payload,
    });
  }
  apply({ state: "started" });
  assert.equal(state.instances?.length, 2);
  for (const stepId of ["a", "b"]) {
    const tag = { stepId, attempt: 1, model: "same", harness: "codex" };
    apply({ ...tag, state: "dispatch" });
    assert.equal(state.instances?.at(-1)?.state, "waiting");
    apply({
      ...tag,
      state: "bound",
      nativeThread: stepId,
      nativeTurn: "turn-" + stepId,
    });
    assert.equal(state.instances?.at(-1)?.state, "running");
  }
  apply({
    state: "retry",
    stepId: "a",
    attempt: 1,
    model: "same",
    harness: "codex",
  });
  apply({
    state: "dispatch",
    stepId: "a",
    attempt: 2,
    model: "same",
    harness: "codex",
  });
  apply({ state: "interrupted" });
  assert.equal(state.instances?.length, 3);
  assert(state.instances?.every((x) => x.end));
  assert.equal(state.instances?.find((x) => x.thread === "a")?.state, "retry");
});
import { projectFlow } from "../src/features/workbench/workflow-projection.js";
test("live workflow uses revision facts only and refuses a missing index, mismatched scope or missing final graph", () => {
  const view = workflowFixture().plans![0];
  const first: RunFact = {
    runId: "run",
    revisionId: "r",
    hash: view.revision.hash,
    index: 1,
    state: "started",
  };
  const dispatched: RunFact = {
    ...first,
    index: 2,
    state: "dispatch",
    stepId: "a",
    attempt: 1,
    harness: "codex",
    model: "same",
  };
  assert.equal(projectFlow(view, []).phase, "expected");
  assert.equal(projectFlow(view, [first, dispatched]).phase, "live");
  assert.equal(
    projectFlow(view, [first, dispatched]).nodes[0].attempts[0].target,
    "unbound",
  );
  for (const next of [
    { ...dispatched, index: 3 },
    { ...dispatched, stepId: "other" },
    { ...dispatched, hash: "f".repeat(64) },
    { ...first, index: 2, state: "completed" as const },
  ])
    assert.equal(projectFlow(view, [first, next]).phase, "incomplete");
});

test("a failed prerequisite explains direct and indirect skips, not cancellations or broken evidence", () => {
  const view = workflowFixture().plans![0];
  view.revision.draft.steps = [
    { ...step, stepId: "c", dependsOn: ["b"] },
    { ...step, stepId: "b", dependsOn: ["a"] },
    step,
    { ...step, stepId: "independent" },
  ];
  const first: RunFact = {
    index: 1,
    runId: "run",
    revisionId: "r",
    hash: view.revision.hash,
    state: "started",
  };
  const start: RunFact = {
    ...first,
    index: 2,
    stepId: "a",
    attempt: 1,
    harness: "codex",
    model: "same",
    state: "dispatch",
  };
  const fail: RunFact = { ...start, index: 3, state: "failed" };
  const live = [first, start, fail];
  assert.deepEqual(
    projectFlow(view, [first, start]).nodes.map((x) => x.blockedBy),
    [[], [], [], []],
  );
  assert.deepEqual(
    projectFlow(view, live).nodes.map((x) => x.blockedBy),
    [["a"], ["a"], [], []],
  );
  for (const broken of [
    [first, start, { ...fail, attempt: 2 }],
    [...live, { ...start, index: 4, stepId: "b" }],
  ]) {
    const invalid = projectFlow(view, broken);
    assert.equal(invalid.phase, "incomplete");
    assert(invalid.nodes.every((x) => !x.blockedBy.length));
  }
  const graph: import("@corax/protocol").WorkflowGraph = {
    runId: "run",
    revisionId: "r",
    hash: first.hash,
    status: "failed",
    generatedAt: new Date().toISOString(),
    artifacts: [],
    commands: [],
    tests: [],
    changes: [],
    nodes: [...view.revision.draft.steps]
      .reverse()
      .map(({ stepId, title, description, dependsOn }) => ({
        stepId,
        title,
        description,
        dependsOn,
        harness: "codex",
        model: "same",
        state: stepId === "a" ? "failed" : "skipped",
        evidence: stepId === "a" ? 3 : 0,
        error: stepId === "a" ? "step_failed" : null,
        ms: 0,
        retries: [],
      })),
  };
  const end: RunFact = { ...first, index: 4, state: "failed" };
  const final = projectFlow(view, [...live, end], graph);
  assert.equal(final.phase, "final");
  assert.deepEqual(final.nodes[0].blockedBy, ["a"]);
  graph.nodes[1].evidence = 2;
  assert.equal(projectFlow(view, [...live, end], graph).phase, "incomplete");
  const stopped = projectFlow(
    view,
    [first, { ...first, index: 2, state: "cancelled" }],
    {
      ...graph,
      status: "cancelled",
      nodes: graph.nodes.map((n) => ({
        ...n,
        state: "skipped",
        evidence: 0,
        error: null,
      })),
    },
  );
  assert.equal(stopped.phase, "final");
  assert(stopped.nodes.every((n) => !n.blockedBy.length));
});

test("a reverse-ordered join shows all failed roots once, live and in the final graph", () => {
  const view = workflowFixture().plans![0];
  const steps = [
    { ...step, stepId: "join", dependsOn: ["a", "via"] },
    { ...step, stepId: "via", dependsOn: ["b", "a"] },
    { ...step, stepId: "b" },
    step,
  ];
  view.revision.draft.steps = steps;
  const base = { runId: "run", revisionId: "r", hash: view.revision.hash };
  const tag = { harness: "codex", model: "same", attempt: 1 };
  const live: RunFact[] = [
    { ...base, index: 1, state: "started" },
    { ...base, ...tag, index: 2, stepId: "a", state: "dispatch" },
    { ...base, ...tag, index: 3, stepId: "b", state: "dispatch" },
    { ...base, ...tag, index: 4, stepId: "a", state: "failed" },
    { ...base, ...tag, index: 5, stepId: "b", state: "failed" },
  ];
  assert.deepEqual(projectFlow(view, live.slice(0, 4)).nodes[0].blockedBy, [
    "a",
  ]);
  assert.deepEqual(projectFlow(view, live).nodes[0].blockedBy, ["a", "b"]);
  const result = projectFlow(
    view,
    [...live, { ...base, index: 6, state: "failed" }],
    {
      ...base,
      status: "failed",
      generatedAt: new Date().toISOString(),
      artifacts: [],
      commands: [],
      tests: [],
      changes: [],
      nodes: [...steps]
        .reverse()
        .map(({ stepId, title, description, dependsOn }) => ({
          stepId,
          title,
          description,
          dependsOn,
          harness: "codex",
          model: "same",
          state: dependsOn.length ? "skipped" : "failed",
          evidence:
            live.find((f) => f.stepId === stepId && f.state === "failed")
              ?.index ?? 0,
          error: dependsOn.length ? null : "step_failed",
          ms: 0,
          retries: [],
        })),
    },
  );
  assert.equal(result.phase, "final");
  assert.deepEqual(result.nodes[0].blockedBy, ["a", "b"]);
  for (const dep of ["unknown", "join"]) {
    steps[1].dependsOn = ["b", dep];
    const broken = projectFlow(view, live);
    assert.equal(broken.phase, "incomplete");
    assert(broken.nodes.every((n) => !n.blockedBy.length));
  }
});

test("nested native observations follow the bound attempt through retries and replay without becoming controls", () => {
  const state = workflowFixture();
  let seq = 0;
  const send = (
    type: "agent.observed" | "run.fact",
    payload: Record<string, unknown>,
    turnId?: string,
  ) => {
    state.instances = projectAgents(state, {
      version: 1,
      sessionId: "s",
      threadId: "main",
      turnId,
      seq: ++seq,
      eventId: "e" + seq,
      occurredAt: new Date().toISOString(),
      type,
      payload,
    });
  };
  const fact = (status: string, stepId?: string, attempt = 1) =>
    send("run.fact", {
      hash: "0".repeat(64),
      runId: "run",
      revisionId: "r",
      index: seq + 1,
      state: status,
      ...(stepId ? { stepId, attempt, harness: "codex", model: "same" } : {}),
      ...(status === "bound"
        ? { nativeThread: stepId, nativeTurn: stepId + String(attempt) }
        : {}),
    });
  const origin = {
    runId: "run",
    stepId: "a",
    attempt: 1,
    thread: "a",
    turn: "a1",
  };
  const base = { version: 1, origin, nativeThread: "child", nativeTurn: "one" };
  const child = {
    ...base,
    kind: "child",
    model: "same",
    status: "running",
    parent: "a",
  };
  const usage = {
    ...base,
    kind: "usage",
    usage: { input: 25, total: 100, window: 50 },
  };
  fact("started");
  send("agent.observed", child);
  assert.equal(state.instances?.length, 2);
  for (const id of ["a", "b"]) {
    fact("dispatch", id);
    fact("bound", id);
  }
  send("agent.observed", { ...child, origin: { ...origin, turn: "b1" } });
  send("agent.observed", child, "main");
  assert.equal(state.instances?.length, 2);
  send("agent.observed", child);
  send("agent.observed", { ...child, parent: "child", nativeThread: "leaf" });
  send("agent.observed", usage);
  const row = (thread: string) =>
    state.instances?.find((x) => x.thread === thread);
  assert.equal(row("child")?.usage?.input, 25);
  assert.equal(row("child")?.fact, undefined);
  assert.equal(row("leaf")?.root, "run:a:1");
  assert.deepEqual(nativeFlow(state, true), { runs: [], detached: [] });
  send("agent.observed", {
    version: 1,
    kind: "usage",
    nativeThread: "b",
    nativeTurn: "b1",
    usage: usage.usage,
  });
  assert.equal(row("b")?.usage?.input, 25);
  fact("retry", "a");
  assert.equal(row("leaf")?.state, "unknown");
  assert.equal(row("child")?.state, "unknown");
  assert.equal(row("b")?.state, "running");
  fact("dispatch", "a", 2);
  fact("bound", "a", 2);
  send("agent.observed", {
    ...child,
    origin: { ...origin, attempt: 2, turn: "a2" },
    nativeTurn: "two",
  });
  send("agent.observed", { ...usage, nativeTurn: "two" });
  send("agent.observed", { ...child, status: "completed" });
  fact("failed", "a", 1);
  const retry = () => state.instances?.find((x) => x.turn === "two");
  assert.equal(retry()?.state, "running");
  assert.equal(retry()?.usage, undefined);
  assert.equal(state.instances?.filter((x) => x.thread === "child").length, 2);
  fact("interrupted");
  assert(state.instances?.every((x) => x.end));
  assert.equal(retry()?.state, "unknown");
});

test("long child histories keep live roots, usage and the final interruption in live and replay views", () => {
  const base = { runId: "long", revisionId: "r", hash: "0".repeat(64) };
  const tag = { stepId: "a", attempt: 1, model: "same", harness: "codex" };
  const origin = {
    runId: "long",
    stepId: "a",
    attempt: 1,
    thread: "worker",
    turn: "bound",
  };
  const child = {
    version: 1,
    kind: "child",
    parent: "worker",
    model: "same",
    nativeThread: "child",
    origin,
  };
  const events: CoraxEvent[] = [];
  function emit(type: CoraxEvent["type"], payload: Record<string, unknown>) {
    const seq = events.length + 1;
    events.push({
      version: 1,
      seq,
      eventId: `e${seq}`,
      type,
      payload,
      sessionId: "s",
      threadId: "main",
      occurredAt: new Date(seq * 1000).toISOString(),
    });
  }
  emit("run.fact", { ...base, index: 1, state: "started" });
  emit("run.fact", { ...base, ...tag, index: 2, state: "dispatch" });
  emit("run.fact", {
    ...base,
    ...tag,
    index: 3,
    state: "bound",
    nativeThread: "worker",
    nativeTurn: "bound",
  });
  for (let i = 0; i < 260; i++) {
    for (const status of ["running", "completed"])
      emit("agent.observed", { ...child, nativeTurn: `child-${i}`, status });
  }
  emit("agent.observed", { ...child, nativeTurn: "final", status: "running" });
  emit("agent.observed", {
    version: 1,
    kind: "usage",
    nativeThread: "worker",
    nativeTurn: "bound",
    origin,
    usage: { input: 41, window: 100, total: 141 },
  });
  emit("run.fact", { ...base, index: 4, state: "interrupted" });
  const play = (live: boolean) => {
    let state = workflowFixture();
    for (const event of events) {
      state = conversationReducer(state, { type: "runner_event", event, live });
      assert(state.instances && state.instances.length <= 256);
      if (event.payload.kind === "usage") {
        const worker = state.instances.find((x) => x.thread === "worker");
        assert(worker && visibleWindow(worker, true)?.percent === 41);
      }
    }
    const rows = state.instances!;
    assert.equal(rows.length, 256);
    assert(rows.every((x) => x.end));
    assert.equal(rows.find((x) => x.fact?.stepId === "b")?.state, "skipped");
    assert.equal(rows.find((x) => x.turn === "final")?.state, "unknown");
    const worker = rows.find((x) => x.thread === "worker")!;
    assert.equal(worker.state, "unknown");
    assert.equal(visibleWindow(worker, true), undefined);
    return rows;
  };
  assert.deepEqual(play(true), play(false));
});

test("a saturated native tree keeps the root through compaction and its completion", () => {
  const state = { ...initialConversationState, sessionId: "s" };
  let seq = 0;
  function emit(type: CoraxEvent["type"], payload: Record<string, unknown>) {
    state.instances = projectAgents(state, {
      version: 1,
      sessionId: "s",
      turnId: "root",
      threadId: "main",
      type,
      payload,
      seq: ++seq,
      eventId: `e${seq}`,
      occurredAt: new Date(seq * 1000).toISOString(),
    });
  }
  emit("turn.started", { source: "native", nativeThread: "main" });
  for (let i = 0; i < 256; i++)
    emit("agent.observed", {
      version: 1,
      kind: "child",
      parent: "main",
      model: "same",
      nativeThread: `child-${i}`,
      nativeTurn: "one",
      status: "running",
    });
  emit("agent.observed", {
    version: 1,
    kind: "compacted",
    nativeThread: "main",
    nativeTurn: "root",
  });
  assert.equal(state.instances?.length, 256);
  assert(state.instances?.find((x) => x.role === "main")?.compacted);
  emit("turn.completed", {});
  assert(
    state.instances?.every(
      (x) => x.end && x.state === (x.role === "main" ? "completed" : "unknown"),
    ),
  );
});

test("input receipts distinguish no files, unrecorded scope, and immutable per-attempt evidence", () => {
  const state = workflowFixture();
  const file = { file: "input.txt", bytes: 17, sha256: "1".repeat(64) };
  state.plans![0].revision.draft.steps[0] = {
    ...step,
    workspaceScope: [file.file, "created.txt"],
    expectedArtifacts: ["created.txt"],
    allowedCapabilities: ["read", "create"],
  };
  let seq = 0;
  const send = (
    status: string,
    stepId?: string,
    inputs?: unknown,
    attempt = 1,
  ) => {
    const payload = {
      hash: "0".repeat(64),
      revisionId: "r",
      runId: "run",
      index: ++seq,
      state: status,
      ...(stepId ? { stepId, harness: "codex", model: "mock", attempt } : {}),
      ...(inputs !== undefined ? { inputs } : {}),
    };
    state.instances = projectAgents(state, {
      version: 1,
      sessionId: "s",
      threadId: "main",
      seq,
      eventId: "e" + seq,
      occurredAt: new Date().toISOString(),
      type: "run.fact",
      payload,
    });
  };
  send("started");
  const row = (key: string) => state.instances?.find((x) => x.key === key);
  for (const invalid of [
    [],
    [file, file],
    [{ ...file, file: "created.txt" }],
    [{ ...file, file: "../input.txt" }],
    [{ ...file, bytes: 32769 }],
    [{ ...file, text: "private" }],
    [{ ...file, sha256: "x" }],
  ]) {
    send("dispatch", "a", invalid);
    assert.equal(row("run:a:1")?.fact?.state, "started");
  }
  send("dispatch", "a", [file]);
  send("dispatch", "a", [{ ...file, bytes: 0 }]);
  send("retry", "a");
  send("dispatch", "a", undefined, 2);
  send("dispatch", "b", []);
  assert.deepEqual(row("run:a:1")?.inputs, [file]);
  assert(row("run:a:1")?.readAt);
  assert.equal(row("run:a:2")?.inputs, undefined);
  assert.deepEqual(row("run:b:1")?.inputs, []);
});
