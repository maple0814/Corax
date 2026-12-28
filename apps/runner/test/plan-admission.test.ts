import test from "node:test";
import assert from "node:assert/strict";
import {
  admit,
  compilePlan,
  reviewPlan,
  revise,
  type Scope,
} from "../src/domain/plan/admission.js";
import type { PlanStep, PlanDraft, PlanView } from "@corax/protocol";
const scope: Scope = {
  sessionId: "conv1",
  workspace: "/repo",
  profiles: [
    {
      id: "codex",
      model: "model",
      harness: "codex",
      concurrency: 1,
      capabilities: ["create", "read"],
    },
  ],
};
const step: PlanStep = {
  stepId: "a",
  title: "create",
  description: "create result",
  dependsOn: [],
  executorProfileId: "codex",
  allowedCapabilities: ["create"],
  workspaceScope: ["demo.ts"],
  acceptanceCriteria: ["not empty"],
  timeout: 30,
  retryPolicy: { maxRetries: 0 },
  expectedArtifacts: ["demo.ts"],
};
const draft: PlanDraft = {
  summary: "demo",
  risks: [],
  steps: [
    {
      ...step,
      stepId: "b",
      dependsOn: ["a"],
      allowedCapabilities: ["read"],
      expectedArtifacts: [],
    },
    step,
  ],
};
test("DAG orders dependencies and rejects ambiguous or unauthorized work before dispatch", () => {
  const compile = (next: unknown) =>
    compilePlan({ ...draft, steps: [draft.steps[0], next] }, scope.profiles);
  assert.deepEqual(
    compile(step).steps.map((s) => s.stepId),
    ["a", "b"],
  );
  for (const change of [
    { stepId: "b" },
    { dependsOn: ["b"] },
    { dependsOn: ["missing"] },
    { timeout: 0 },
    { retryPolicy: { maxRetries: 4 } },
    { workspaceScope: ["../bad"] },
    { workspaceScope: ["C:/test"] },
    { workspaceScope: ["CON"] },
    { acceptanceCriteria: [] },
    { command: "sh" },
    { allowedCapabilities: ["read"] },
    { workspaceScope: [] },
    { executorProfileId: "absent" },
  ])
    assert.throws(() => compile({ ...step, ...change }));
  assert.throws(() =>
    compilePlan(draft, [{ ...scope.profiles[0], capabilities: ["read"] }]),
  );
});

test("dispatch input scope is bounded per step after expected artifacts are excluded", () => {
  const inputs = Array.from({ length: 32 }, (_, i) => `input-${i}.txt`);
  const accepted = {
    ...step,
    stepId: "bounded",
    allowedCapabilities: ["read"] as const,
    workspaceScope: inputs,
    expectedArtifacts: [],
  };
  assert.equal(
    compilePlan({ ...draft, steps: [accepted] }, scope.profiles).steps[0]
      .workspaceScope.length,
    32,
  );
  assert.throws(
    () =>
      compilePlan(
        {
          ...draft,
          steps: [
            {
              ...accepted,
              workspaceScope: [...inputs, "input-32.txt"],
            },
          ],
        },
        scope.profiles,
      ),
    /invalid_plan/,
  );
  const withArtifact = {
    ...accepted,
    stepId: "artifact",
    allowedCapabilities: ["read", "create"] as const,
    workspaceScope: [...inputs, "output.txt"],
    expectedArtifacts: ["output.txt"],
  };
  assert.equal(
    compilePlan({ ...draft, steps: [withArtifact] }, scope.profiles).steps[0]
      .workspaceScope.length,
    33,
  );
});
test("approval binds exact immutable content, session, workspace, scope and model", () => {
  const revision = revise(draft, scope, "planner");
  const view: PlanView = { revision };
  assert.throws(() => admit(view, scope));
  assert.throws(() =>
    reviewPlan(view, scope, "other", revision.hash, "approved"),
  );
  for (const decision of ["rejected", "revision_requested"] as const)
    assert.throws(() =>
      admit(
        {
          revision,
          review: reviewPlan(
            view,
            scope,
            revision.revisionId,
            revision.hash,
            decision,
          ),
        },
        scope,
      ),
    );
  view.review = reviewPlan(
    view,
    scope,
    revision.revisionId,
    revision.hash,
    "approved",
  );
  assert.equal(admit(view, scope).steps.length, 2);
  assert.throws(() =>
    reviewPlan(view, scope, revision.revisionId, revision.hash, "approved"),
  );
  for (const change of [
    { workspace: "/other" },
    { sessionId: "other" },
    { profiles: [{ ...scope.profiles[0], model: "other" }] },
  ])
    assert.throws(() => admit(view, { ...scope, ...change }));
  const next = revise(
    { ...draft, summary: "changed" },
    scope,
    "planner",
    revision,
  );
  assert.deepEqual(next.changes, ["~summary"]);
  assert.throws(() => admit({ ...view, revision: next }, scope));
  revision.draft.steps[0].description = "substituted";
  assert.throws(() => admit(view, scope), /hash_mismatch/);
});

test("approval is refused when the current executor loses an approved capability", () => {
  const revision = revise(draft, scope, "planner");
  const view: PlanView = { revision };
  view.review = reviewPlan(
    view,
    scope,
    revision.revisionId,
    revision.hash,
    "approved",
  );

  const downgraded: Scope = {
    ...scope,
    profiles: [
      {
        ...scope.profiles[0],
        capabilities: ["read"],
      },
    ],
  };

  assert.throws(() => admit(view, downgraded), /unsupported_profile/);
});
