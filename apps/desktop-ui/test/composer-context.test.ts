import assert from "node:assert/strict";
import test from "node:test";
import {
  isComposerContextCurrent,
  type ComposerContextIdentity,
} from "../src/app/composer-context-guard.js";

const identity: ComposerContextIdentity = {
  generation: 2,
  instanceId: "runner-b",
  workspace: "/workspace/b",
};

test("accepts a composer response only for the current connected context", () => {
  assert.equal(isComposerContextCurrent(identity, identity, true), true);
  assert.equal(isComposerContextCurrent(identity, identity, false), false);
  assert.equal(
    isComposerContextCurrent(identity, { ...identity, generation: 1 }, true),
    false,
  );
  assert.equal(
    isComposerContextCurrent(
      identity,
      { ...identity, instanceId: "runner-a" },
      true,
    ),
    false,
  );
  assert.equal(
    isComposerContextCurrent(
      identity,
      { ...identity, workspace: "/workspace/a" },
      true,
    ),
    false,
  );
});

test("a newer refresh invalidates a late response from the same Runner", () => {
  const first = identity;
  const second = { ...identity, generation: 3 };
  assert.equal(isComposerContextCurrent(first, second, true), false);
  assert.equal(isComposerContextCurrent(second, second, true), true);
});
