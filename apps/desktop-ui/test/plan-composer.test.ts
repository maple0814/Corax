import {
  proposeStep,
  proposalCurrent,
} from "../src/features/worktrees/step-proposal.js";
import assert from "node:assert/strict";
import test from "node:test";
import { retryFixture } from "./workflow-retry-fixture.js";
import {
  latestUserRequest,
  planLocksComposer,
  planRevisionDraft,
} from "../src/features/workbench/plan-composer.js";

test("ordinary conversation remains available around orchestration plans", () => {
  const awaiting = structuredClone(retryFixture(0).plans!.at(-1)!);
  delete awaiting.review;
  assert.equal(planLocksComposer(undefined), false);
  assert.equal(planLocksComposer(awaiting), true);
  assert.equal(
    planLocksComposer({
      ...awaiting,
      review: {
        ...retryFixture(0).plans!.at(-1)!.review!,
        decision: "rejected",
      },
    }),
    false,
  );
  assert.equal(
    planLocksComposer({
      ...awaiting,
      review: {
        ...retryFixture(0).plans!.at(-1)!.review!,
        decision: "revision_requested",
      },
    }),
    false,
  );
  assert.equal(planLocksComposer(retryFixture(0).plans!.at(-1)!), true);
  const running = retryFixture(11);
  const terminal = retryFixture(100).facts!.at(-1)!;
  assert.equal(
    planLocksComposer(running.plans!.at(-1), [], [], running.facts),
    true,
  );
  assert.equal(
    planLocksComposer(
      running.plans!.at(-1),
      [],
      [],
      [...running.facts!, terminal],
    ),
    false,
  );
  for (const mismatch of [
    { runId: "other" },
    { hash: "0".repeat(64) },
    { stepId: "b", attempt: 1, state: "cancelled" as const },
  ]) {
    assert.equal(
      planLocksComposer(
        running.plans!.at(-1),
        [],
        [],
        [...running.facts!, { ...terminal, ...mismatch }],
      ),
      true,
    );
  }
  for (const state of ["failed", "cancelled", "interrupted"] as const) {
    assert.equal(
      planLocksComposer(
        running.plans!.at(-1),
        [],
        [],
        [...running.facts!, { ...terminal, state }],
      ),
      false,
    );
  }
  const finished = retryFixture(100);
  assert.equal(
    planLocksComposer(
      finished.plans!.at(-1),
      finished.workflows,
      finished.workflowIssues,
    ),
    false,
  );
});

test("a requested plan revision restores the exact request in orchestration mode", () => {
  assert.equal(
    latestUserRequest([
      { role: "user", text: "prior request" },
      { role: "assistant", text: "plan JSON" },
      { role: "user", text: "continue" },
    ]),
    "continue",
  );
  assert.equal(
    planRevisionDraft("/corax orchestrate compare cache strategies"),
    "/corax orchestrate compare cache strategies",
  );
  assert.equal(planRevisionDraft("继续"), "/corax orchestrate 继续");
  assert.equal(planRevisionDraft(undefined), "/corax orchestrate ");
});

test("plan edits cannot promote imported or undelivered text into an orchestration request", () => {
  assert.equal(
    latestUserRequest([
      { role: "user", text: "original" },
      { role: "user", text: "imported", imported: true },
      { role: "user", text: "unsent", delivery: "unknown" },
    ]),
    "original",
  );
});

test("a worktree proposal includes one reviewed independent step and requires a matching revision", () => {
  const view = structuredClone(retryFixture(0).plans!.at(-1)!);
  const step = view.revision.draft.steps.find((s) => !s.dependsOn.length)!;
  const proposal = proposeStep((k) => k, view, step.stepId);
  assert.ok(proposal);
  assert.ok(proposalCurrent((k) => k, proposal, view));
  assert.ok(proposal.draft.startsWith("/corax orchestrate "));
  assert.ok(proposal.draft.includes(view.revision.hash));
  assert.ok(!proposal.draft.includes(view.revision.workspace));
  assert.ok(!proposalCurrent((k) => k, { ...proposal, hash: "other" }, view));
  view.review!.decision = "rejected";
  assert.equal(
    proposeStep((k) => k, view, step.stepId),
    undefined,
  );
  view.review!.decision = "approved";
  step.dependsOn = ["prior"];
  assert.equal(
    proposeStep((k) => k, view, step.stepId),
    undefined,
  );
  step.dependsOn = [];
  step.description = "x".repeat(4096);
  assert.equal(
    proposeStep((k) => k, view, step.stepId),
    undefined,
  );
});
