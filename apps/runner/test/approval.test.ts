import assert from "node:assert/strict";
import test from "node:test";
import {
  canRespondToApproval,
  decodeApprovalRequest,
} from "../src/domain/approval/approval.js";
import type { CodexServerRequest } from "../src/codex/app-server.js";

const expected = {
  threadId: "thread-1",
  turnId: "turn-1",
  workspace: "/tmp/corax-workspace",
};

function request(
  method: string,
  params: Record<string, unknown>,
): CodexServerRequest {
  return { id: 7, method, params };
}

test("decodes a file approval and refuses an extra workspace root", () => {
  const base = {
    threadId: expected.threadId,
    turnId: expected.turnId,
    itemId: "item-1",
    startedAtMs: Date.now(),
    grantRoot: null,
    reason: null,
  };
  const accepted = decodeApprovalRequest(
    request("item/fileChange/requestApproval", base),
    expected,
    () => "approval-1",
  );
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.equal(accepted.value.canAccept, true);
  assert.equal(canRespondToApproval(accepted.value, "accept"), true);

  const expanded = decodeApprovalRequest(
    request("item/fileChange/requestApproval", {
      ...base,
      grantRoot: "/tmp/outside",
    }),
    expected,
    () => "approval-2",
  );
  assert.equal(expanded.ok, true);
  if (!expanded.ok) return;
  assert.equal(expanded.value.canAccept, false);
  assert.equal(canRespondToApproval(expanded.value, "accept"), false);
  assert.equal(canRespondToApproval(expanded.value, "decline"), true);
});

test("command approval requires the selected workspace and no added permission profile", () => {
  const params = {
    threadId: expected.threadId,
    turnId: expected.turnId,
    itemId: "item-command-1",
    startedAtMs: Date.now(),
    kind: "command",
    command: "printf fixture > result.txt",
    cwd: expected.workspace,
    environmentId: "local",
    availableDecisions: ["accept", "decline", "cancel"],
    proposedExecpolicyAmendment: ["future policy is not selected"],
  };
  const accepted = decodeApprovalRequest(
    request("item/commandExecution/requestApproval", params),
    expected,
    () => "approval-command",
  );
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.equal(accepted.value.canAccept, true);
  assert.equal(accepted.value.command, "printf fixture > result.txt");

  const expanded = decodeApprovalRequest(
    request("item/commandExecution/requestApproval", {
      ...params,
      additionalPermissions: { network: { enabled: true } },
    }),
    expected,
    () => "approval-command-expanded",
  );
  assert.equal(expanded.ok, true);
  if (!expanded.ok) return;
  assert.equal(expanded.value.canAccept, false);
});

test("rejects invalid or cross-turn approval requests before presenting them", () => {
  const base = {
    threadId: expected.threadId,
    turnId: expected.turnId,
    itemId: "item-1",
    startedAtMs: Date.now(),
  };
  assert.deepEqual(
    decodeApprovalRequest(
      request("item/permissions/requestApproval", base),
      expected,
      () => "approval-1",
    ),
    { ok: false, code: "approval_unsupported_method" },
  );
  assert.deepEqual(
    decodeApprovalRequest(
      request("item/fileChange/requestApproval", {
        ...base,
        turnId: "turn-stale",
      }),
      expected,
      () => "approval-2",
    ),
    { ok: false, code: "approval_binding_mismatch" },
  );
  assert.deepEqual(
    decodeApprovalRequest(
      request("item/commandExecution/requestApproval", {
        ...base,
        kind: "command",
        command: "printf safe",
      }),
      expected,
      () => "approval-3",
    ),
    { ok: false, code: "approval_invalid_params" },
  );
});
