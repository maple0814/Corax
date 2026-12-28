import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { PlanStep } from "@corax/protocol";
import { sendCommand } from "./fixtures/runner-server.js";
import { setup, read, write, verify } from "./fixtures/executor-choice.js";
test("parallel without an address keeps the self-first implementation on the main thread", async (t) => {
  const { f, threadId, calls, propose, run } = await setup(t);
  const proposal = await propose("/corax parallel build", [write, verify]);
  assert.equal(proposal?.draft.steps[0].executorProfileId, "main");
  assert.deepEqual(calls, []);
  assert.deepEqual(readdirSync(f.workspace), [".corax"]);
  assert.deepEqual(await run(), [threadId]);
  assert.deepEqual(calls, ["main:write"]);
  assert.equal(readFileSync(join(f.workspace, "task.txt"), "utf8"), "main");
});
test("self-first takes an implementation after analysis and leaves verification independent", async (t) => {
  const { f, threadId, calls, propose, run } = await setup(t);
  const r = await propose("分别检查 A 和 B", [
    read,
    { ...write, dependsOn: ["read"] },
    verify,
  ]);
  assert.deepEqual(
    r?.draft.steps.map((s) => s.executorProfileId),
    ["codex", "main", "checksum"],
  );
  assert.deepEqual(await run(), ["worker-0", threadId]);
  assert.deepEqual(calls, ["default:read", "main:write"]);
  assert.equal(readFileSync(join(f.workspace, "task.txt"), "utf8"), "main");
});
test("existing implementation ownership, pure analysis and checksum-only have distinct defaults", async (t) => {
  const { propose, calls } = await setup(t);
  const one = await propose("/corax orchestrate split", [
    write,
    {
      ...write,
      stepId: "next",
      workspaceScope: ["other.txt"],
      expectedArtifacts: ["other.txt"],
      executorProfileId: "main",
    },
  ]);
  assert.deepEqual(
    one?.draft.steps.map((s) => s.executorProfileId),
    ["codex", "main"],
  );
  assert.equal(
    (await propose("/corax orchestrate inspect", [read]))?.draft.steps[0]
      .executorProfileId,
    "main",
  );
  assert.equal(
    (await propose("/corax orchestrate check", [{ ...verify, dependsOn: [] }]))
      ?.draft.steps[0].executorProfileId,
    "checksum",
  );
  assert.deepEqual(calls, []);
});
for (const [text, executor] of [
  ["@codex build"],
  ["请委派给 Codex build"],
  ["delegate to codex build"],
  ["/corax delegate build"],
  ["/corax parallel @codex build"],
  ["请委派：创建文件"],
  ["请委派：创建文件", "chosen"],
  ["@executor build", "chosen"],
  ["/corax orchestrate build", "chosen"],
])
  test(
    text + ": explicit independent work wins even without main generation",
    async (t) => {
      const { f, calls, propose, run } = await setup(t, false);
      const r = await propose(text, [write, verify], executor);
      assert.equal(
        r?.executors?.find((x) => x.id === "codex")?.model,
        executor ?? "default",
      );
      assert.deepEqual(await run(), ["worker-0"]);
      assert.deepEqual(calls, [(executor ?? "default") + ":write"]);
      assert.equal(
        readFileSync(join(f.workspace, "task.txt"), "utf8"),
        executor ?? "default",
      );
    },
  );
test("a planner cannot change a named target, invent a worker, smuggle capabilities or delegate again", async (t) => {
  const { f, store, sessionId, calls, propose } = await setup(t);
  for (const [text, step] of [
    ["@codex build", { ...write, executorProfileId: "main" }],
    ["/corax orchestrate build", { ...write, executorProfileId: "ghost" }],
    ["/corax orchestrate build", { ...write, executorProfileId: "checksum" }],
    ["@codex inspect", { ...verify, dependsOn: [] }],
    ["@codex inspect", { ...read, allowedCapabilities: ["delegate"] }],
  ] as const) {
    assert.equal(await propose(text, [step as PlanStep]), undefined);
  }
  assert.equal(
    store
      .listEvents(sessionId, 0)
      .events.filter((e) => e.type === "plan.invalid").length,
    5,
  );
  assert.deepEqual(calls, []);
  assert.deepEqual(readdirSync(f.workspace), [".corax"]);
});
test("ambiguous, missing, unavailable or conflicting executor: no planner, dispatch or write", async (t) => {
  const { f, send, port, calls } = await setup(t);
  for (const [text, executor] of [
    ["@executor test"],
    ["@unknown test"],
    ["@codex @executor test"],
    ["@codex @"],
    ["@codex delegate to"],
    ["@codex"],
    ["请委派给"],
    ["@codex：检查 A"],
    ["/corax delegate @codex build", "api:deepseek"],
    ["@executor test", "missing"],
    ["delegate to unknown test"],
  ])
    assert.equal(
      (await send(text, executor)).error?.code,
      "model_not_available",
    );
  f.codex.identity.version = "0.0.1";
  assert.equal(
    (await send("@codex test")).error?.code,
    "capability_unavailable",
  );
  f.codex.identity.version = "0.177.4";
  delete port.generateCandidate;
  assert.equal((await send("@codex test")).error?.code, "model_not_available");
  assert.equal(f.codex.turnStarts, 0);
  assert.deepEqual(calls, []);
  assert.deepEqual(readdirSync(f.workspace), [".corax"]);
});
test("only the user can reassign a named worker to main with a fresh approval", async (t) => {
  const { f, store, sessionId, threadId, calls, run, propose } = await setup(t);
  const first = await propose("@codex build", [write]);
  assert(first);
  const scope = { sessionId, revisionId: first.revisionId, hash: first.hash };
  assert(
    (
      await sendCommand(f, "ok", {
        ...scope,
        type: "plan.review",
        decision: "approved",
      })
    ).ok,
  );
  assert(
    (
      await sendCommand(f, "edit", {
        ...scope,
        type: "plan.adjust",
        stepId: "write",
        dependsOn: [],
        executor: "main",
      })
    ).ok,
  );
  const next = store.latestPlan(sessionId)!;
  assert.equal(next.review, undefined);
  assert.notEqual(next.revision.hash, first.hash);
  assert.equal(next.revision.parentId, first.revisionId);
  assert(!(await sendCommand(f, "old", { ...scope, type: "run.start" })).ok);
  assert.deepEqual(await run(), [threadId]);
  assert.deepEqual(calls, ["main:write"]);
});
