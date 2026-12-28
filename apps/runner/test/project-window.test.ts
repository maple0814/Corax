import assert from "node:assert/strict";
import { test } from "node:test";
import { projectRequests } from "../../../scripts/fixtures/project-probe.js";

for (const method of [
  "thread/list",
  "thread/read",
  "thread/resume",
  "turn/start",
  "approval/accept",
]) {
  test(`project return fails closed before sending unexpected ${method}`, () => {
    const guard = projectRequests("return");
    guard.outgoing({ version: 1, method: "initialize" });
    assert.throws(
      () => guard.outgoing({ version: 1, method }),
      /project_rpc_mismatch/,
    );
    // A swallowed RPC exception must still make the overall run fail.
    assert.throws(guard.verify, /project_rpc_mismatch/);
  });
}

test("project guard requires an independent matching receipt for each outgoing request", () => {
  for (const received of [
    ["thread/start"],
    ["thread/start", "thread/list", "turn/start"],
    ["turn/start", "thread/start"],
  ]) {
    const guard = projectRequests("second");
    for (const method of ["thread/start", "turn/start"])
      guard.outgoing({ version: 1, method });
    received.forEach(guard.observe);
    assert.throws(guard.verify, /project_rpc_mismatch/);
  }
});
