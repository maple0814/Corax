import test from "node:test";
import assert from "node:assert/strict";
import { isPlanView, nextExecutorReturn } from "@corax/protocol";
import {
  assignmentChanges,
  downstreamOf,
} from "../src/features/workbench/workflow-assignments.js";
import {
  assignments,
  connectionAssignments,
  returnedAssignment,
} from "./assignment-fixture.js";
import { connectionIds } from "./api-response-fixture.js";
import {
  executorName,
  executorOption,
  plannerName,
} from "../src/features/workbench/plan-identity.js";
import { conversationReducer } from "../src/app/conversation-reducer.js";

test("review leaves the return intact, while invalidation or eviction removes it", () => {
  let state = returnedAssignment();
  const [original, current] = state.plans!;
  const r = current.revision;
  const review = {
    ...original.review!,
    revisionId: r.revisionId,
    hash: r.hash,
  };
  function replay(
    type: "plan.revised" | "plan.reviewed" | "plan.invalid",
    payload: Record<string, unknown>,
    itemId?: string,
  ) {
    const seq = state.lastSequence + 1;
    return conversationReducer(state, {
      type: "runner_event",
      event: {
        type,
        version: 1,
        seq,
        eventId: `next-${seq}`,
        sessionId: "s",
        threadId: "root",
        occurredAt: r.createdAt,
        payload,
        itemId,
      },
    });
  }
  state = replay("plan.reviewed", { revision: r, review });
  assert.equal(state.executorReturn?.source.hash, original.revision.hash);
  assert.equal(
    replay("plan.invalid", { code: "invalid_plan" }).executorReturn,
    undefined,
  );
  let parent = r;
  for (let n = 3; n <= 17; n++) {
    const revision = structuredClone(parent);
    revision.parentId = parent.revisionId;
    revision.revisionId = `edit-${n}`;
    revision.hash = n.toString(16).padStart(64, "0");
    revision.draft.steps[0].dependsOn = n % 2 ? ["b"] : [];
    state = replay("plan.revised", { revision }, "adjust:a");
    assert.equal(
      state.executorReturn?.source.hash,
      n <= 16 ? original.revision.hash : undefined,
    );
    parent = revision;
  }
  assert.equal(state.plans?.length, 16);
  assert.equal(state.plans?.[0].revision.hash, r.hash);
});

test("replay offers only an explicitly removed worker, never a new plan, invalid chain or unmarked legacy proposal", () => {
  const state = returnedAssignment();
  assert.equal(state.executorReturn?.profile.model, "chosen");
  assert.equal(
    state.executorReturn?.targetHash,
    state.plans?.[1].revision.hash,
  );
  assert.deepEqual(
    state.plans?.[1].revision.executors?.map((p) => p.id),
    ["main"],
  );
  for (const ids of [
    {},
    { itemId: "adjust:b" },
    { turnId: "plan" },
    { turnId: "plan", itemId: "adjust:a" },
  ])
    assert.equal(returnedAssignment(ids).executorReturn, undefined);
  assert.equal(returnedAssignment(undefined, true).executorReturn, undefined);
  const [source, main] = state.plans!.map((p) => p.revision);
  for (const change of [
    { parentId: "other" },
    { mainInstance: "changed" },
    { author: "different" },
    { workspace: "other" },
    { sessionId: "other" },
    { draft: { ...main.draft, summary: "new task" } },
  ])
    assert.equal(
      nextExecutorReturn(
        source,
        { ...main, ...change },
        { itemId: "adjust:a" },
      ),
      undefined,
    );
});

test("assignment comparison needs the direct parent from the same workspace and conversation", () => {
  const { original, current } = assignments();
  assert(isPlanView(original) && isPlanView(current));
  const parent = original.revision;
  const r = current.revision;
  const unrelated = { revision: { ...parent, revisionId: "other" } };
  assert.deepEqual(assignmentChanges(r, [original, unrelated, current]), [
    {
      id: "join",
      before: { executor: "exec · fixture / same", dependencies: "a" },
      after: { executor: "main · fixture / same", dependencies: "b" },
    },
  ]);
  for (const list of [
    [],
    [unrelated],
    [original, original],
    [{ revision: { ...parent, workspace: "other" } }],
    [{ revision: { ...parent, sessionId: "other" } }],
  ])
    assert.equal(assignmentChanges(r, list), undefined);
  assert.deepEqual(original.revision.draft.steps[2].dependsOn, ["a"]);
  assert.equal(original.review?.decision, "approved");
  assert(!current.review);
});

test("a revision changing only the connection exposes both same-name recipients before approval", () => {
  const { original, current } = connectionAssignments();
  assert(isPlanView(original) && isPlanView(current));
  assert.deepEqual(original.revision.draft, current.revision.draft);
  const changes = assignmentChanges(current.revision, [original, current]);
  assert.deepEqual(
    changes?.map((c) => c.id),
    ["a"],
  );
  assert(changes?.[0].before?.executor.includes(`API [${connectionIds[0]}]`));
  assert(changes[0].after?.executor.includes(`API [${connectionIds[1]}]`));
  assert(!changes[0].after?.executor.includes(connectionIds[0]));
  current.revision.executors = structuredClone(original.revision.executors);
  assert.deepEqual(assignmentChanges(current.revision, [original]), []);
});

test("the planner, main candidate and assigned worker require their own matching evidence", () => {
  const { original, current } = connectionAssignments();
  const r = current.revision;
  const worker = r.executors![0];
  assert(plannerName(r).includes(connectionIds[0]));
  assert(executorOption(r, "main").includes(connectionIds[0]));
  assert.equal(executorName(r, "main"), "main");
  assert(executorName(r, "custom").includes(connectionIds[1]));
  assert(
    executorOption(original.revision, "custom").includes(connectionIds[0]),
  );
  for (const change of [
    { author: "fixture · another" },
    { mainInstance: "codex:private" },
    { mainInstance: worker.ref },
    { plannerRef: undefined },
  ]) {
    const other = { ...r, ...change };
    assert.equal(plannerName(other), other.author);
    assert.equal(executorOption(other, "main"), "main");
    assert(executorName(other, "custom").includes(connectionIds[1]));
  }
  for (const change of [
    { ref: undefined },
    { harness: "codex" },
    { model: "different" },
  ]) {
    const p = { ...worker, ...change };
    assert.equal(
      executorName({ ...r, executors: [p] }, "custom"),
      `custom · fixture / ${p.model}`,
    );
  }
  assert.equal(
    executorName({ ...r, executors: undefined }, "custom"),
    "custom",
  );
  worker.id = r.draft.steps[0].executorProfileId = "main";
  assert(isPlanView(current));
  assert.equal(plannerName(r), r.author);
  assert.equal(executorName(r, "main"), "main · fixture / same");
  worker.ref = r.plannerRef;
  assert(executorName(r, "main").includes(connectionIds[0]));
  assert(plannerName(r).includes(connectionIds[0]));
});

test("executor version and harness changes are visible even when both model labels match", () => {
  const { original, current } = connectionAssignments();
  const worker = current.revision.executors![0];
  worker.ref = original.revision.executors![0].ref;
  worker.version = "chat-v2";
  const change = assignmentChanges(current.revision, [original])?.[0];
  assert(change?.before?.executor.endsWith("api chat-v1"));
  assert(change?.after?.executor.endsWith("api chat-v2"));
  worker.version = "chat-v1";
  worker.harness = "codex";
  delete worker.ref;
  delete original.revision.executors![0].ref;
  assert(
    assignmentChanges(current.revision, [
      original,
    ])?.[0].after?.executor.endsWith("codex chat-v1"),
  );
});

test("a dependency cannot point to a downstream step even in reverse display order", () => {
  const { original, current } = assignments();
  assert.deepEqual(
    [...downstreamOf(original.revision.draft.steps.reverse(), "a")],
    ["a", "join", "last"],
  );
  assert.deepEqual([...downstreamOf(current.revision.draft.steps, "a")], ["a"]);
  assert.deepEqual(
    [...downstreamOf(current.revision.draft.steps, "b")],
    ["b", "join", "last"],
  );
});
