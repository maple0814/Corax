import test from "node:test";
import assert from "node:assert/strict";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { realpathSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import {
  isPlanView,
  isRunFact,
  isWorkflowGraph,
  type CoraxEvent,
  type PlanStep,
  type PlanView,
  type RunFact,
  type WorkflowGraph,
} from "@corax/protocol";
import { revise, reviewPlan } from "../../runner/src/domain/plan/admission.js";
import { SqliteStore } from "../../runner/src/persistence/sqlite-store.js";
import { fileDigest } from "../../runner/src/persistence/backup.js";
import {
  conversationReducer,
  initialConversationState,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import { revisionEvidence } from "../src/features/workbench/workflow-evidence.js";
import { projectFlow } from "../src/features/workbench/workflow-projection.js";
import {
  WorkflowStatus,
  workflowStepsVisible,
} from "../src/features/workbench/WorkflowStatus.js";
import { Workflow } from "../src/features/plan/Workflow.js";
import { translate } from "../src/i18n/index.js";

// tsx evaluates the JSX in the production component with the classic React
// runtime. Keep this compatibility shim local to the static markup test.
(globalThis as typeof globalThis & { React: typeof React }).React = React;

const now = "2026-12-26T00:00:00.000Z";

type Fixture = {
  store: SqliteStore;
  workspace: string;
  sessionId: string;
  runId: string;
};

type Recovered = ReturnType<typeof readFixture> & {
  events: ReturnType<SqliteStore["listEvents"]>["events"];
  workflow: WorkflowGraph;
};

function createFixture(
  root: string,
  mutate?: (fact: RunFact, index: number) => RunFact,
): Fixture {
  const workspace = realpathSync(root);
  const store = new SqliteStore(join(workspace, "data", "history.sqlite"));
  const sessionId = "workflow-session";
  const threadId = "workflow-thread";
  const runId = "workflow-run";
  store.saveSession({
    id: sessionId,
    threadId,
    workspace,
    status: "idle",
    createdAt: now,
    updatedAt: now,
    contextSnapshot: { workspace },
  });
  const scope = {
    sessionId,
    workspace,
    profiles: [
      {
        id: "checksum-a",
        model: "sha256-a",
        harness: "checksum",
        capabilities: ["read"] as const,
        concurrency: 1,
        version: "unknown",
      },
      {
        id: "checksum-b",
        model: "sha256-b",
        harness: "checksum",
        capabilities: ["read"] as const,
        concurrency: 1,
        version: "unknown",
      },
    ],
  };
  const step = (
    stepId: string,
    file: string,
    dependsOn: string[] = [],
    executorProfileId = "checksum-a",
  ) =>
    ({
      stepId,
      title: `Read ${stepId}`,
      description: `Verify ${file}`,
      dependsOn,
      executorProfileId,
      allowedCapabilities: ["read"],
      workspaceScope: [file],
      expectedArtifacts: [],
      acceptanceCriteria: ["digest"],
      timeout: 5,
      retryPolicy: { maxRetries: 0 },
    }) satisfies PlanStep;
  const revision = revise(
    {
      summary: "recoverable workflow",
      risks: [],
      steps: [
        step("read-a", "approved-a.txt"),
        step("read-b", "approved-b.txt", ["read-a"], "checksum-b"),
      ],
    },
    scope,
    "planner",
  );
  const review = reviewPlan(
    { revision },
    scope,
    revision.revisionId,
    revision.hash,
    "approved",
  );
  const append = (type: CoraxEvent["type"], payload: CoraxEvent["payload"]) => {
    const seq = store.latestSequence() + 1;
    store.appendEvent({
      version: 1,
      seq,
      eventId: `workflow-event-${seq}`,
      sessionId,
      threadId,
      occurredAt: now,
      type,
      payload,
    });
  };
  append("plan.revised", { revision });
  append("plan.reviewed", { revision, review });
  const run = { runId, revisionId: revision.revisionId, hash: revision.hash };
  const facts: RunFact[] = [
    { ...run, index: 1, state: "started" },
    {
      ...run,
      index: 2,
      state: "dispatch",
      stepId: "read-a",
      attempt: 1,
      harness: "checksum",
      model: "sha256-a",
      identity: "unknown",
      inputs: [{ file: "approved-a.txt", sha256: "a".repeat(64), bytes: 1 }],
    },
    {
      ...run,
      index: 3,
      state: "verified",
      stepId: "read-a",
      attempt: 1,
      harness: "checksum",
      model: "sha256-a",
      identity: "unknown",
      file: "approved-a.txt",
      sha256: "a".repeat(64),
    },
    {
      ...run,
      index: 4,
      state: "succeeded",
      stepId: "read-a",
      attempt: 1,
      harness: "checksum",
      model: "sha256-a",
      identity: "unknown",
    },
    {
      ...run,
      index: 5,
      state: "dispatch",
      stepId: "read-b",
      attempt: 1,
      harness: "checksum",
      model: "sha256-b",
      identity: "unknown",
      inputs: [{ file: "approved-b.txt", sha256: "b".repeat(64), bytes: 1 }],
    },
    {
      ...run,
      index: 6,
      state: "verified",
      stepId: "read-b",
      attempt: 1,
      harness: "checksum",
      model: "sha256-b",
      identity: "unknown",
      file: "approved-b.txt",
      sha256: "b".repeat(64),
    },
    {
      ...run,
      index: 7,
      state: "succeeded",
      stepId: "read-b",
      attempt: 1,
      harness: "checksum",
      model: "sha256-b",
      identity: "unknown",
    },
    { ...run, index: 8, state: "completed" },
  ];
  facts.forEach((fact, index) =>
    append("run.fact", mutate?.(fact, index) ?? fact),
  );
  return { store, workspace, sessionId, runId };
}

function readFixture(store: SqliteStore, sessionId: string, runId: string) {
  const events = store.listEvents(sessionId, 0).events;
  const view = events.find((event) => event.type === "plan.reviewed")?.payload;
  const facts = events
    .filter((event) => event.type === "run.fact")
    .map((event) => event.payload)
    .filter(isRunFact);
  const graph = events.find(
    (event) => event.type === "workflow.graph",
  )?.payload;
  assert(isPlanView(view));
  assert(isWorkflowGraph(graph));
  assert(facts.every((fact) => fact.runId === runId));
  return { view, facts, graph } as {
    view: PlanView;
    facts: RunFact[];
    graph: WorkflowGraph;
  };
}

function readRecovered(
  store: SqliteStore,
  sessionId: string,
  runId: string,
): Recovered {
  const replay = readFixture(store, sessionId, runId);
  return {
    ...replay,
    events: store.listEvents(sessionId, 0).events,
    workflow: store.workflow(sessionId, runId),
  };
}

function assertProjection(
  recovered: Recovered,
  expectedEvents: Recovered["events"],
) {
  assert.deepEqual(recovered.events, expectedEvents);
  assert.deepEqual(
    recovered.facts,
    expectedEvents
      .filter((event) => event.type === "run.fact")
      .map((event) => event.payload)
      .filter(isRunFact),
  );
  assert.deepEqual(recovered.graph, recovered.workflow);
  const flow = projectFlow(recovered.view, recovered.facts, recovered.workflow);
  assert.equal(flow.phase, "final");
  assert.deepEqual(flow.final, recovered.workflow);
  const html = renderToStaticMarkup(
    createElement(Workflow, {
      graph: flow.final!,
      nodes: flow.nodes,
      t: (key: string) => key,
    }),
  );
  assert.match(html, /<section class="workflow" aria-label="flowTitle">/);
  for (const node of recovered.workflow.nodes) {
    const start = html.indexOf(
      `id="${recovered.workflow.runId}-${node.stepId}"`,
    );
    assert.notEqual(start, -1);
    const end = html.indexOf("</details>", start);
    assert.notEqual(end, -1);
    const markup = html.slice(start, end);
    assert.match(markup, new RegExp(`class="workflow-node ${node.state}"`));
    assert.match(markup, new RegExp(node.model));
    assert.match(markup, new RegExp(node.harness));
    assert.match(markup, new RegExp(`flowEvidence.*#${node.evidence}`));
    for (const dependency of node.dependsOn) {
      assert.match(
        html,
        new RegExp(`href="#${recovered.workflow.runId}-${dependency}"`),
      );
    }
  }
}

test("cold recovery keeps the persisted graph and accessible desktop projection identical", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-workflow-ui-")));
  const fixture = createFixture(root);
  t.after(() => {
    try {
      fixture.store.close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  const preRecoveryBackup = join(
    dirname(fixture.store.path),
    fixture.store.backup(),
  );
  fixture.store.recoverInterrupted();
  const baseline = readRecovered(
    fixture.store,
    fixture.sessionId,
    fixture.runId,
  );
  const postRecoveryBackup = join(
    dirname(fixture.store.path),
    fixture.store.backup(),
  );
  const receipt = JSON.parse(
    readFileSync(postRecoveryBackup + ".json", "utf8"),
  ) as {
    sha256: string;
  };
  assert.equal(fileDigest(postRecoveryBackup), receipt.sha256);
  const historyPath = fixture.store.path;
  fixture.store.close();

  const reopen = (path: string, recover: boolean) => {
    const store = new SqliteStore(path);
    try {
      if (recover) store.recoverInterrupted();
      return readRecovered(store, fixture.sessionId, fixture.runId);
    } finally {
      store.close();
    }
  };
  const firstReopen = reopen(historyPath, true);
  const secondReopen = reopen(historyPath, true);
  assertProjection(firstReopen, baseline.events);
  assertProjection(secondReopen, baseline.events);

  const restore = (name: string, recover: boolean) => {
    const restoredPath = join(root, name, "history.sqlite");
    mkdirSync(dirname(restoredPath), { recursive: true });
    new SqliteStore(restoredPath).close();
    copyFileSync(
      name === "pre" ? preRecoveryBackup : postRecoveryBackup,
      restoredPath,
    );
    return reopen(restoredPath, recover);
  };
  const restoredPostRecovery = restore("post", true);
  assertProjection(restoredPostRecovery, baseline.events);
  const restoredPreRecovery = restore("pre", true);
  assert.deepEqual(restoredPreRecovery.facts, baseline.facts);
  assert.deepEqual(restoredPreRecovery.workflow, baseline.workflow);
  assert.equal(
    restoredPreRecovery.events.filter(
      (event) => event.type === "workflow.graph",
    ).length,
    1,
  );
});

test("recovery rejects sequence conflicts and does not project malformed facts as a final graph", (t) => {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-workflow-invalid-")),
  );
  const fixture = createFixture(root, (fact, index) =>
    index === 3 ? { ...fact, index: 2 } : fact,
  );
  t.after(() => {
    try {
      fixture.store.close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  fixture.store.recoverInterrupted();
  const events = fixture.store.listEvents(fixture.sessionId, 0).events;
  const unavailable = events.find(
    (event) => event.type === "workflow.unavailable",
  );
  assert(unavailable);
  assert.equal(
    (unavailable.payload as { code?: string }).code,
    "graph_inconsistent",
  );
  assert.throws(
    () => fixture.store.workflow(fixture.sessionId, fixture.runId),
    /graph_gap/,
  );

  const duplicate = events.find((event) => event.type === "session.status");
  const seq = fixture.store.latestSequence() + 1;
  assert.throws(
    () =>
      fixture.store.appendEvent({
        version: 1,
        seq,
        eventId: duplicate?.eventId ?? "workflow-event-1",
        sessionId: fixture.sessionId,
        threadId: "workflow-thread",
        occurredAt: now,
        type: "session.status",
        payload: { status: "idle" },
      }),
    /persistence_event_id_conflict/,
  );
  assert.throws(
    () =>
      fixture.store.appendEvent({
        version: 1,
        seq: seq + 2,
        eventId: "workflow-gap",
        sessionId: fixture.sessionId,
        threadId: "workflow-thread",
        occurredAt: now,
        type: "session.status",
        payload: { status: "idle" },
      }),
    /persistence_event_sequence_gap/,
  );
});

test("recovery fails closed for independent fact scope and hash violations", (t) => {
  const roots: string[] = [];
  const fixtures: Fixture[] = [];
  t.after(() => {
    for (const fixture of fixtures) {
      try {
        fixture.store.close();
      } catch {
        // The case may already have closed its store after an assertion.
      }
    }
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });
  const cases: Array<[string, (fact: RunFact, index: number) => RunFact]> = [
    [
      "index-gap",
      (fact, index) => (index === 3 ? { ...fact, index: 5 } : fact),
    ],
    [
      "wrong-hash",
      (fact, index) => (index === 1 ? { ...fact, hash: "f".repeat(64) } : fact),
    ],
    [
      "wrong-revision",
      (fact, index) =>
        index === 1 ? { ...fact, revisionId: "foreign-revision" } : fact,
    ],
    [
      "unknown-step",
      (fact, index) =>
        index === 1 ? { ...fact, stepId: "foreign-step" } : fact,
    ],
    [
      "out-of-scope-file",
      (fact, index) => (index === 2 ? { ...fact, file: "outside.txt" } : fact),
    ],
  ];
  for (const [name, mutate] of cases) {
    const root = realpathSync(
      mkdtempSync(join(tmpdir(), `corax-workflow-${name}-`)),
    );
    roots.push(root);
    const fixture = createFixture(root, mutate);
    fixtures.push(fixture);
    fixture.store.recoverInterrupted();
    const events = fixture.store.listEvents(fixture.sessionId, 0).events;
    const unavailable = events.find(
      (event) => event.type === "workflow.unavailable",
    );
    assert(unavailable, name);
    assert.equal(
      events.filter((event) => event.type === "workflow.graph").length,
      0,
      name,
    );
    assert.throws(
      () => fixture.store.workflow(fixture.sessionId, fixture.runId),
      /graph_|legacy_plan/,
      name,
    );

    let conversation: ConversationUiState = {
      ...initialConversationState,
      sessionId: fixture.sessionId,
      threadId: "workflow-thread",
    };
    for (const event of events) {
      conversation = conversationReducer(conversation, {
        type: "runner_event",
        event,
        live: false,
      });
    }
    assert.equal(conversation.workflowIssues?.length, 1, name);
    assert.equal(conversation.workflows, undefined, name);
    const view = conversation.plans?.at(-1);
    assert(view, name);
    const evidence = revisionEvidence(conversation, view);
    assert.equal(evidence.issue?.code, "graph_inconsistent", name);
    assert.equal(evidence.graph, undefined, name);
    const flow = projectFlow(
      view,
      evidence.facts,
      evidence.graph,
      conversation.instances,
    );
    assert.equal(workflowStepsVisible(evidence.issue, flow.phase), false, name);
    const t = (key: Parameters<typeof translate>[1]) => translate("zh-CN", key);
    const html = renderToStaticMarkup(
      createElement(WorkflowStatus, {
        t,
        issue: evidence.issue,
        phase: flow.phase,
      }),
    );
    assert.match(html, /运行证据无法与已批准的计划核对/);
    assert.doesNotMatch(html, /class="workflow-node/);
    assert.doesNotMatch(html, /flowEvidence/);
  }
});

test("same-scene revisions keep failed, skipped, and unavailable evidence through replay and backup recovery", (t) => {
  const root = realpathSync(
    mkdtempSync(join(tmpdir(), "corax-workflow-same-scene-")),
  );
  const path = join(root, "data", "history.sqlite");
  const store = new SqliteStore(path);
  const sessionId = "same-scene-session";
  const threadId = "same-scene-thread";
  const now = "2026-12-27T00:00:00.000Z";
  const scope = {
    sessionId,
    workspace: root,
    profiles: [
      {
        id: "checksum-a",
        model: "sha256-a",
        harness: "checksum",
        capabilities: ["read"] as const,
        concurrency: 1,
      },
      {
        id: "checksum-b",
        model: "sha256-b",
        harness: "checksum",
        capabilities: ["read"] as const,
        concurrency: 1,
      },
    ],
  };
  store.saveSession({
    id: sessionId,
    threadId,
    workspace: root,
    status: "idle",
    createdAt: now,
    updatedAt: now,
    contextSnapshot: { workspace: root },
  });
  const append = (type: CoraxEvent["type"], payload: CoraxEvent["payload"]) => {
    const seq = store.latestSequence() + 1;
    store.appendEvent({
      version: 1,
      seq,
      eventId: `same-scene-event-${seq}`,
      sessionId,
      threadId,
      occurredAt: now,
      type,
      payload,
    });
  };
  const step = (
    stepId: string,
    executorProfileId: string,
    dependsOn: string[] = [],
  ): PlanStep => ({
    stepId,
    title: `Read ${stepId}`,
    description: `Verify ${stepId}`,
    dependsOn,
    executorProfileId,
    allowedCapabilities: ["read"],
    workspaceScope: [`${stepId}.txt`],
    expectedArtifacts: [],
    acceptanceCriteria: ["digest"],
    timeout: 5,
    retryPolicy: { maxRetries: 0 },
  });
  const approve = (revision: ReturnType<typeof revise>) => {
    const review = reviewPlan(
      { revision },
      scope,
      revision.revisionId,
      revision.hash,
      "approved",
    );
    append("plan.revised", { revision });
    append("plan.reviewed", { revision, review });
    return revision;
  };
  const addFact = (
    runId: string,
    revision: ReturnType<typeof revise>,
    index: number,
    state: RunFact["state"],
    stepId?: string,
    extra: Partial<RunFact> = {},
  ) =>
    append("run.fact", {
      runId,
      revisionId: revision.revisionId,
      hash: revision.hash,
      index,
      state,
      ...(stepId
        ? {
            stepId,
            attempt: 1,
            harness: "checksum",
            model: "sha256-a",
            identity: "unknown",
          }
        : {}),
      ...extra,
    });
  const addSuccessfulRead = (
    runId: string,
    revision: ReturnType<typeof revise>,
    index: number,
    stepId: string,
    profile: "a" | "b",
  ) => {
    const model = profile === "a" ? "sha256-a" : "sha256-b";
    const file = `${stepId}.txt`;
    addFact(runId, revision, index, "dispatch", stepId, {
      harness: "checksum",
      model,
      inputs: [{ file, sha256: profile.repeat(64), bytes: 1 }],
    });
    addFact(runId, revision, index + 1, "verified", stepId, {
      harness: "checksum",
      model,
      file,
      sha256: profile.repeat(64),
    });
    addFact(runId, revision, index + 2, "succeeded", stepId, {
      harness: "checksum",
      model,
    });
    return index + 3;
  };

  t.after(() => {
    try {
      store.close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  const revisionA = approve(
    revise(
      {
        summary: "initial callback checks",
        risks: [],
        steps: [
          step("read-a", "checksum-a"),
          step("read-b", "checksum-b", ["read-a"]),
        ],
      },
      scope,
      "planner",
    ),
  );
  addFact("run-a", revisionA, 1, "started");
  let next = addSuccessfulRead("run-a", revisionA, 2, "read-a", "a");
  addFact("run-a", revisionA, next, "dispatch", "read-b", {
    harness: "checksum",
    model: "sha256-b",
    inputs: [{ file: "read-b.txt", sha256: "b".repeat(64), bytes: 1 }],
  });
  addFact("run-a", revisionA, next + 1, "failed", "read-b", {
    harness: "checksum",
    model: "sha256-b",
    detail: "checksum_failed",
  });
  addFact("run-a", revisionA, next + 2, "failed", undefined, {
    detail: "step_failed",
  });
  store.recoverInterrupted();

  const revisionB = approve(
    revise(
      {
        summary: "revised callback checks",
        risks: [],
        steps: [
          step("read-a", "checksum-a"),
          step("read-b", "checksum-b"),
          step("read-c", "checksum-a", ["read-b"]),
        ],
      },
      scope,
      "planner",
      revisionA,
    ),
  );
  addFact("run-b", revisionB, 1, "started");
  next = addSuccessfulRead("run-b", revisionB, 2, "read-a", "a");
  addFact("run-b", revisionB, next, "dispatch", "read-b", {
    harness: "checksum",
    model: "sha256-b",
    inputs: [{ file: "read-b.txt", sha256: "b".repeat(64), bytes: 1 }],
  });
  addFact("run-b", revisionB, next + 1, "failed", "read-b", {
    harness: "checksum",
    model: "sha256-b",
    detail: "executor_failed",
  });
  addFact("run-b", revisionB, next + 2, "failed", undefined, {
    detail: "step_failed",
  });
  store.recoverInterrupted();

  const revisionC = approve(
    revise(
      {
        summary: "unavailable recovery check",
        risks: [],
        steps: [step("read-a", "checksum-a")],
      },
      scope,
      "planner",
      revisionB,
    ),
  );
  addFact("run-c", revisionC, 1, "started");
  addFact("run-c", revisionC, 3, "dispatch", "read-a", {
    harness: "checksum",
    model: "sha256-a",
    inputs: [{ file: "read-a.txt", sha256: "a".repeat(64), bytes: 1 }],
  });
  addFact("run-c", revisionC, 4, "failed", undefined, {
    detail: "step_failed",
  });
  store.recoverInterrupted();

  const baseline = store.listEvents(sessionId, 0).events;
  const graphA = store.workflow(sessionId, "run-a");
  const graphB = store.workflow(sessionId, "run-b");
  assert.equal(graphA.status, "failed");
  assert.deepEqual(
    graphA.nodes.map((node) => [node.stepId, node.state]),
    [
      ["read-a", "succeeded"],
      ["read-b", "failed"],
    ],
  );
  assert.equal(graphB.status, "failed");
  assert.deepEqual(
    graphB.nodes.map((node) => [node.stepId, node.state]),
    [
      ["read-a", "succeeded"],
      ["read-b", "failed"],
      ["read-c", "skipped"],
    ],
  );
  assert.equal(graphA.revisionId, revisionA.revisionId);
  assert.equal(graphB.revisionId, revisionB.revisionId);
  assert.notEqual(graphA.revisionId, graphB.revisionId);
  assert.equal(
    baseline.filter((event) => event.type === "workflow.unavailable").length,
    1,
  );

  const project = (events: CoraxEvent[]) => {
    let state: ConversationUiState = {
      ...initialConversationState,
      sessionId,
      threadId,
    };
    for (const event of events)
      state = conversationReducer(state, {
        type: "runner_event",
        event,
        live: false,
      });
    const viewB = state.plans?.find(
      (view) => view.revision.revisionId === revisionB.revisionId,
    );
    const viewC = state.plans?.find(
      (view) => view.revision.revisionId === revisionC.revisionId,
    );
    assert(viewB && viewC);
    const evidenceB = revisionEvidence(state, viewB);
    const evidenceC = revisionEvidence(state, viewC);
    assert(evidenceB.graph && evidenceB.facts.length > 0);
    assert.equal(evidenceB.graph.runId, "run-b");
    assert(
      evidenceB.facts.every((fact) => fact.revisionId === revisionB.revisionId),
    );
    assert.equal(evidenceB.issue, undefined);
    assert.equal(evidenceC.graph, undefined);
    assert.equal(evidenceC.issue?.code, "graph_inconsistent");
    const flow = projectFlow(viewB, evidenceB.facts, evidenceB.graph);
    assert.equal(flow.phase, "final");
    assert.deepEqual(
      flow.final!.nodes.map((node) => [node.stepId, node.state]),
      [
        ["read-a", "succeeded"],
        ["read-b", "failed"],
        ["read-c", "skipped"],
      ],
    );
    const html = renderToStaticMarkup(
      createElement(Workflow, {
        graph: flow.final!,
        nodes: flow.nodes,
        t: (key: string) => key,
      }),
    );
    assert.match(html, /class="workflow-node failed"/);
    assert.match(html, /class="workflow-node skipped"/);
    assert.match(html, /href="#run-b-read-b"/);
    return state;
  };
  project(baseline);

  const backup = store.backup();
  const verified = store.verifyBackup(backup);
  assert.equal(verified.events, baseline.length);
  assert.equal(verified.lastSeq, baseline.at(-1)?.seq);
  store.close();

  const reopen = (target: string) => {
    const reopened = new SqliteStore(target);
    try {
      reopened.recoverInterrupted();
      const events = reopened.listEvents(sessionId, 0).events;
      assert.deepEqual(events, baseline);
      assert.deepEqual(reopened.workflow(sessionId, "run-a"), graphA);
      assert.deepEqual(reopened.workflow(sessionId, "run-b"), graphB);
      project(events);
    } finally {
      reopened.close();
    }
  };
  const live = new SqliteStore(path);
  live.close();
  reopen(path);
  for (const name of ["restore-one", "restore-two"]) {
    const restoredPath = join(root, name, "history.sqlite");
    mkdirSync(dirname(restoredPath), { recursive: true });
    new SqliteStore(restoredPath).close();
    copyFileSync(join(dirname(path), backup), restoredPath);
    reopen(restoredPath);
  }
});
