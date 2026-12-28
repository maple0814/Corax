import assert from "node:assert/strict";
import test from "node:test";
import { isRunFact, type RunFact } from "@corax/protocol";
import {
  conversationReducer,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import { revisionEvidence } from "../src/features/workbench/workflow-evidence.js";
import { projectFlow } from "../src/features/workbench/workflow-projection.js";
import {
  acceptsIntervention,
  cancellableRun,
} from "../src/features/workbench/run-controls.js";
import { retryFixture } from "./workflow-retry-fixture.js";

const [start, dispatch, bound, sibling, other] = retryFixture(5).facts!;
function emit(c: ConversationUiState, f: RunFact, live = true) {
  assert(isRunFact(f));
  const seq = c.lastSequence + 1;
  return conversationReducer(c, {
    type: "runner_event",
    live,
    event: {
      version: 1,
      sessionId: "s",
      threadId: "root",
      type: "run.fact",
      payload: f,
      eventId: `e${seq}`,
      seq,
      occurredAt: new Date(seq * 1000).toISOString(),
    },
  });
}

test("a missing dispatch, wrong executor or out-of-order binding cannot create a live agent", () => {
  for (const [through, bad] of [
    [0, bound],
    [1, { ...bound, index: 2 }],
    [2, { ...bound, model: "other" }],
    [2, { ...bound, identity: "v2" }],
    [2, { ...bound, attempt: 2 }],
    [2, { ...bound, index: 5 }],
    [
      4,
      {
        ...other,
        nativeThread: bound.nativeThread,
        nativeTurn: bound.nativeTurn,
      },
    ],
  ] as const) {
    const initial = retryFixture(through);
    const next = emit(initial, bad);
    assert.equal(next.facts?.at(-1), bad);
    assert(
      !next.instances?.some((x) => !x.end),
      `prefix ${through}: ${bad.index}`,
    );
    assert(!next.instances?.some((x) => x.fact === bad));
    assert.equal(projectFlow(next.plans![0], next.facts!).phase, "incomplete");
    assert.deepEqual(emit(initial, bad, false), next);
  }
});

test("only a prior approval in this group permits a run, even after later approval and a complete graph", () => {
  for (const mode of ["different session", "unapproved", "no snapshot"]) {
    const state = retryFixture(0);
    const view = state.plans![0];
    if (mode === "different session") {
      view.revision.sessionId = view.review!.sessionId = "elsewhere";
    } else if (mode === "unapproved") delete view.review;
    else delete view.revision.executors;
    const early = emit(state, start);
    assert(!early.instances?.length && !early.monitorNotice, mode);
    const full = retryFixture();
    const replay = full.facts!.slice(1).reduce((c, f) => emit(c, f), {
      ...early,
      plans: full.plans,
    } as ConversationUiState);
    assert(!replay.instances?.length, mode);
    const evidence = revisionEvidence(
      { ...replay, workflows: full.workflows },
      full.plans![0],
    );
    assert.equal(evidence.issue?.code, "graph_inconsistent");
    assert(!evidence.graph);
  }
});

test("a second run or late binding cannot revive a completed revision", () => {
  const final = retryFixture();
  for (const f of [
    { ...start, runId: "different" },
    { ...bound, index: 13, stepId: "b", attempt: 2 },
  ]) {
    const next = emit(final, f);
    assert.deepEqual(next.instances, final.instances);
    assert(!next.monitorNotice);
    assert(!revisionEvidence(next, next.plans![0]).graph);
  }
});

test("a read-only step cannot claim a file even when it is in scope", () => {
  const state = retryFixture(3);
  state.plans![0].revision.draft.steps[0].workspaceScope = ["input.js"];
  const bad: RunFact = {
    ...dispatch,
    index: 4,
    state: "intent",
    file: "input.js",
    sha256: "1".repeat(64),
  };
  const next = emit(state, bad);
  assert.equal(projectFlow(next.plans![0], next.facts!).phase, "incomplete");
  assert(!next.instances?.some((x) => x.fact?.file));
});

const command = {
  type: "attempt.retry",
  sessionId: "s",
  revisionId: start.revisionId,
  hash: start.hash,
  runId: start.runId,
  stepId: "a",
  attempt: 1,
} as const;

test("an impossible completion cannot unlock sending even with the next index and right owner", () => {
  const active = retryFixture(1);
  const bogus = emit(active, { ...start, index: 2, state: "completed" });
  assert.equal(bogus.activeRun, active.activeRun);
  assert(!cancellableRun(bogus));
  assert(bogus.runGaps?.includes(start.revisionId));
  const recovered = emit(bogus, {
    ...start,
    index: 3,
    state: "interrupted",
    detail: "runner_restart",
  });
  assert(!recovered.activeRun);
  assert(revisionEvidence(recovered, recovered.plans![0]).issue);
});

test("a foreign terminal cannot release the active run or redirect cancel; ambiguous ownership suspends commands", () => {
  const initial = retryFixture(5);
  const end: RunFact = { ...start, index: 6, state: "interrupted" };
  const foreign = emit(initial, {
    ...end,
    runId: "another",
    revisionId: "elsewhere",
  });
  assert.equal(cancellableRun(foreign), initial.activeRun);
  assert(acceptsIntervention(foreign, command));
  for (const bad of [
    { ...end, revisionId: "elsewhere" },
    { ...end, hash: "2".repeat(64) },
    { ...end, runId: "another" },
    { ...end, index: 4 },
  ]) {
    const conflict = emit(initial, bad);
    assert.equal(conflict.activeRun, initial.activeRun);
    assert(!cancellableRun(conflict));
    assert(!acceptsIntervention(conflict, command));
    assert(conflict.instances?.every((x) => x.end && x.state === "unknown"));
    const terminal = emit(conflict, end);
    assert(!terminal.activeRun);
    assert(revisionEvidence(terminal, terminal.plans![0]).issue);
  }
});

test("a stop before binding stays pending; retry targets do not transfer between siblings or attempts", () => {
  let c = emit(retryFixture(2), {
    ...dispatch,
    index: 3,
    state: "stopping",
    detail: "stop_requested",
  });
  c = emit(c, { ...bound, index: 4 });
  assert.equal(
    c.instances?.find((x) => x.thread === "first")?.state,
    "stopping",
  );
  assert(!acceptsIntervention(c, command));
  assert(cancellableRun(c));
  const retry = retryFixture(9);
  assert(!acceptsIntervention(retry, command));
  assert(!acceptsIntervention(retry, { ...command, attempt: 2 }));
  assert(acceptsIntervention(retry, { ...command, stepId: "b" }));
  assert(
    acceptsIntervention(retry, {
      ...command,
      attempt: 2,
      type: "attempt.stop",
    }),
  );
  assert(
    !acceptsIntervention(
      { ...retry, historyReadOnly: true },
      { ...command, stepId: "b" },
    ),
  );
  assert(!cancellableRun(retryFixture()));
});

test("a failed input before dispatch and a local check without a native turn still project", () => {
  const failed = emit(retryFixture(1), { ...dispatch, state: "failed" });
  assert.equal(
    failed.instances?.find((x) => x.fact?.stepId === "a")?.state,
    "failed",
  );
  const base = retryFixture(1);
  base.plans![0].revision.executors![0].harness = "checksum";
  base.plans![0].revision.draft.steps[0].workspaceScope = ["check.js"];
  const local = { ...dispatch, harness: "checksum" };
  const running = emit(base, local);
  assert(acceptsIntervention(running, command));
  const receipt: RunFact = {
    ...local,
    state: "verified",
    file: "check.js",
    sha256: "1".repeat(64),
    index: 3,
  };
  const checked = emit(running, receipt);
  assert.deepEqual(checked.instances?.find((x) => x.role === "local")?.files, [
    receipt,
  ]);
  const interrupted = emit(checked, {
    ...start,
    index: 4,
    state: "interrupted",
    detail: "runner_restart",
  });
  assert(!interrupted.activeRun && !interrupted.runGaps);
  assert(interrupted.instances?.every((x) => x.end));
});

test("verification belongs to the dispatch of this attempt and this file, including after retry", () => {
  const state = retryFixture(1);
  state.plans![0].revision.executors![0].harness = "checksum";
  state.plans![0].revision.draft.steps[0].workspaceScope = ["a.js", "b.js"];
  const input = (file: string, digit: string) => ({
    file,
    bytes: 1,
    sha256: digit.repeat(64),
  });
  const first = { ...dispatch, harness: "checksum" };
  const old = input("a.js", "a");
  const current = input("a.js", "c");
  const other = input("b.js", "b");
  const live = emit(state, { ...first, inputs: [old, other] });
  const retry = emit(live, { ...first, state: "retry", index: 3 });
  const second = { ...first, attempt: 2, index: 4 };
  const dispatched = emit(retry, { ...second, inputs: [current, other] });
  const verified = emit(dispatched, {
    ...second,
    index: 5,
    state: "verified",
    file: other.file,
    sha256: other.sha256,
  });
  const receipt: RunFact = {
    ...second,
    index: 6,
    state: "verified",
    file: current.file,
    sha256: current.sha256,
  };
  assert(!emit(verified, receipt).runGaps?.length);
  for (const sha256 of [old.sha256, other.sha256]) {
    const bad = { ...receipt, sha256 };
    const conflict = emit(verified, bad);
    assert(conflict.runGaps?.includes("rev"));
    assert(!conflict.instances?.some((x) => x.files?.includes(bad)));
    assert.equal(
      projectFlow(conflict.plans![0], conflict.facts!).phase,
      "incomplete",
    );
    assert.deepEqual(emit(verified, bad, false), conflict);
  }
});

test("history rolls over without losing this run, and a truncated active prefix is never reconstructed", () => {
  const base = retryFixture(0);
  base.facts = Array.from({ length: 4096 }, (_, i) => ({
    ...start,
    runId: `old${i}`,
    revisionId: `old${i}`,
  }));
  const running = [start, dispatch, bound, sibling, other].reduce(
    (c, f) => emit(c, f),
    base,
  );
  assert.equal(running.facts?.length, 4096);
  assert(acceptsIntervention(running, command));
  const trimmed = emit(
    { ...running, facts: running.facts!.slice(-4) },
    { ...start, index: 6, state: "interrupted" },
  );
  assert(trimmed.runGaps?.includes("rev"));
  assert(!trimmed.activeRun && !cancellableRun(trimmed));
});
