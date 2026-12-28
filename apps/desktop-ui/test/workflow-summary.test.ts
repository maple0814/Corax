import assert from "node:assert/strict";
import test from "node:test";
import { revisionSummary } from "../src/features/workbench/workflow-summary.js";

test("revision summary gives empty change lists a placeholder", () => {
  assert.equal(revisionSummary("已批准", []), "已批准 · —");
  assert.equal(revisionSummary("Approved", []), "Approved · —");
  assert.equal(
    revisionSummary("Approved", ["Added a file", "Updated a test"]),
    "Approved · Added a file · Updated a test",
  );
});
