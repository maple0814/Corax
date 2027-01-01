import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { isCoraxEvent, type PlanRevision } from "@corax/protocol";
import { sendCommand } from "./fixtures/runner-server.js";
import { setup, write, verify } from "./fixtures/executor-choice.js";

function edit(r: PlanRevision, executor: string, restore?: string) {
  const { sessionId, revisionId, hash } = r;
  return {
    type: "plan.adjust" as const,
    sessionId,
    revisionId,
    hash,
    executor,
    stepId: "write",
    dependsOn: [],
    ...(restore ? { restore } : {}),
  };
}

test("returning the only worker requires the exact source and a new review, including after an intervening edit", async (t) => {
  const { f, store, sessionId, calls, run, propose } = await setup(t);
  const first = (await propose(
    "@executor build",
    [write, { ...verify, dependsOn: [] }],
    "chosen",
  ))!;
  assert((await sendCommand(f, "main", edit(first, "main"))).ok);
  const main = store.latestPlan(sessionId)!.revision;
  assert.deepEqual(
    main.executors?.map((e) => e.id),
    ["checksum", "main"],
  );
  const scope = { sessionId, revisionId: main.revisionId, hash: main.hash };
  assert(
    (
      await sendCommand(f, "review-main", {
        ...scope,
        type: "plan.review",
        decision: "approved",
      })
    ).ok,
  );
  assert.equal(
    (await sendCommand(f, "implicit", edit(main, "codex"))).error?.code,
    "stale_review",
  );
  assert.equal(
    (await sendCommand(f, "forged", edit(main, "codex", main.hash))).error
      ?.code,
    "stale_review",
  );
  assert(
    (
      await sendCommand(f, "dependency", {
        ...edit(main, "checksum"),
        stepId: "verify",
        dependsOn: ["write"],
      })
    ).ok,
  );
  const changed = store.latestPlan(sessionId)!.revision;
  assert(
    (await sendCommand(f, "return", edit(changed, "codex", first.hash))).ok,
  );
  const next = store.latestPlan(sessionId)!;
  assert.equal(next.review, undefined);
  assert.equal(next.revision.parentId, changed.revisionId);
  assert.deepEqual(next.revision.executors, first.executors);
  assert.deepEqual(next.revision.draft.steps[1].dependsOn, ["write"]);
  assert(!(await sendCommand(f, "old", { ...scope, type: "run.start" })).ok);
  const log = store.listEvents(sessionId, 0).events;
  assert(log.every(isCoraxEvent));
  assert.deepEqual(
    log
      .filter((e) => e.type === "plan.revised")
      .slice(1)
      .map((e) => e.itemId),
    ["adjust:write", "adjust:verify", "adjust:write"],
  );
  assert.deepEqual(await run(), ["worker-0"]);
  assert.deepEqual(calls, ["chosen:write"]);
  assert.equal(readFileSync(join(f.workspace, "task.txt"), "utf8"), "chosen");
});

test("an unavailable independent model cannot be substituted and does not block the current main assignment", async (t) => {
  const { f, store, sessionId, threadId, calls, run, propose } = await setup(t);
  const source = (await propose("@executor build", [write], "chosen"))!;
  assert((await sendCommand(f, "main", edit(source, "main"))).ok);
  const main = store.latestPlan(sessionId)!.revision;
  f.codex.models = f.codex.models.slice(0, 1);
  const list = t.mock.method(f.codex, "listModels");
  assert(
    (
      await sendCommand(f, "clear", {
        type: "storage.clear",
        scope: "runtime_cache",
      })
    ).ok,
  );
  assert.equal(
    (await sendCommand(f, "return", edit(main, "codex", source.hash))).error
      ?.code,
    "stale_review",
  );
  assert.equal(list.mock.callCount(), 1);
  assert.equal(store.latestPlan(sessionId)?.revision.hash, main.hash);
  assert.deepEqual(await run(), [threadId]);
  assert.deepEqual(calls, ["main:write"]);
});

test("a temporarily missing workspace refuses return without replacing the proposal", async (t) => {
  const { f, store, sessionId, calls, propose } = await setup(
    t,
    true,
    undefined,
    "external",
  );
  const source = (await propose("@executor build", [write], "chosen"))!;
  assert((await sendCommand(f, "main", edit(source, "main"))).ok);
  const main = store.latestPlan(sessionId)!.revision;
  const moved = join(f.projectRoot, "moved");
  renameSync(f.workspace, moved);
  try {
    assert.equal(
      (await sendCommand(f, "missing", edit(main, "codex", source.hash))).error
        ?.code,
      "stale_review",
    );
  } finally {
    renameSync(moved, f.workspace);
  }
  assert.equal(store.latestPlan(sessionId)?.revision.hash, main.hash);
  assert.deepEqual(calls, []);
});

test("a new plan cannot reclaim an earlier worker even with the same steps and a direct parent", async (t) => {
  const { f, store, sessionId, calls, propose } = await setup(t);
  const source = (await propose("@executor build", [write], "chosen"))!;
  const main = (await propose("/corax orchestrate again", [write]))!;
  assert.equal(main.parentId, source.revisionId);
  assert.equal(
    (await sendCommand(f, "return", edit(main, "codex", source.hash))).error
      ?.code,
    "stale_review",
  );
  assert.equal(store.latestPlan(sessionId)?.revision.hash, main.hash);
  assert.deepEqual(calls, []);
});

test("only sixteen proposals count toward a return, with reviews interleaved", async (t) => {
  const { f, store, sessionId, calls, propose } = await setup(t);
  const source = (await propose("@executor build", [write, verify], "chosen"))!;
  assert((await sendCommand(f, "main", edit(source, "main"))).ok);
  for (let i = 2; i <= 17; i++) {
    const current = store.latestPlan(sessionId)!.revision;
    const { revisionId, hash } = current;
    assert(
      (
        await sendCommand(f, `approved-${i}`, {
          type: "plan.review",
          decision: "approved",
          sessionId,
          revisionId,
          hash,
        })
      ).ok,
    );
    const choice = store.executorReturn(sessionId);
    assert.equal(choice?.source.hash, i <= 16 ? source.hash : undefined);
    if (i === 17) {
      assert.equal(
        (await sendCommand(f, "expired", edit(current, "codex", source.hash)))
          .error?.code,
        "stale_review",
      );
      assert.equal(store.latestPlan(sessionId)?.review?.hash, hash);
    } else {
      assert(
        (
          await sendCommand(f, `edit-${i}`, {
            ...edit(current, "checksum"),
            stepId: "verify",
            dependsOn: i % 2 ? ["write"] : [],
          })
        ).ok,
      );
    }
  }
  assert.deepEqual(calls, []);
});
