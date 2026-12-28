import assert from "node:assert/strict";
import test from "node:test";
import { isCoraxCommand } from "../src/index.js";

test("a return command can name a source digest, never a model or executable profile", () => {
  const edit = {
    type: "plan.adjust",
    sessionId: "s",
    revisionId: "r",
    hash: "a".repeat(64),
    stepId: "check",
    executor: "codex",
    dependsOn: [],
  };
  const restore = "b".repeat(64);
  assert(isCoraxCommand(edit));
  assert(isCoraxCommand({ ...edit, restore }));
  for (const changes of [
    { restore: "chosen" },
    { restore: restore.slice(1) },
    { restore: { model: "chosen" } },
    { restore, model: "chosen" },
    { restore, executor: "main" },
    { restore, executor: "checksum" },
  ])
    assert(!isCoraxCommand({ ...edit, ...changes }));
});
