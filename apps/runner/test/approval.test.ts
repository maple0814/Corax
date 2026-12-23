import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { createContextSnapshot } from "../src/context/context-snapshot.js";
import {
  canRespondToApproval,
  decodeApprovalRequest,
} from "../src/domain/approval/approval.js";
import type { CodexServerRequest } from "../src/codex/app-server.js";
import type { CodexAppServerPort } from "../src/codex/app-server.js";
import { ApprovalService } from "../src/server/approval-service.js";
import type { Session } from "../src/server/session-state.js";

const expected = {
  threadId: "thread-1",
  turnId: "turn-1",
  workspace: "/tmp/corax-workspace",
};

class ApprovalCodex extends EventEmitter implements CodexAppServerPort {
  readonly identity = undefined;
  readonly stderrText = "";
  readonly responses: Array<{
    id: number | string;
    result: Record<string, unknown>;
  }> = [];
  readonly rejections: Array<{
    id: number | string;
    code: number;
    message: string;
  }> = [];

  async start(): Promise<void> {}
  threadMatches = true;
  async matchesThreadWorkspace(): Promise<boolean> {
    return this.threadMatches;
  }
  async startThread(): Promise<{ id: string; raw: Record<string, unknown> }> {
    return { id: "thread-1", raw: {} };
  }
  async listModels(): Promise<never[]> {
    return [];
  }
  async startTurn(): Promise<{ id: string; raw: Record<string, unknown> }> {
    return { id: "turn-1", raw: {} };
  }
  async interruptTurn(): Promise<void> {}
  respondToServerRequest(
    id: number | string,
    result: Record<string, unknown>,
  ): void {
    this.responses.push({ id, result });
  }
  rejectServerRequest(
    id: number | string,
    code = -32601,
    message = "Unsupported request",
  ): void {
    this.rejections.push({ id, code, message });
  }
  async stop(): Promise<boolean> {
    return true;
  }
}

function session(): Session {
  return {
    id: "session-1",
    threadId: expected.threadId,
    workspace: expected.workspace,
    contextSnapshot: createContextSnapshot({
      workspace: expected.workspace,
      sessionId: "session-1",
      threadId: expected.threadId,
    }),
    status: "running",
    activeTurnId: expected.turnId,
  };
}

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

test("expires a pending approval locally without sending a late decision", async () => {
  const codex = new ApprovalCodex();
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const service = new ApprovalService(
    codex,
    (type, _session, payload) => events.push({ type, payload }),
    { approvalTtlMs: 5 },
  );
  service.handleRequest(
    session(),
    request("item/fileChange/requestApproval", {
      threadId: expected.threadId,
      turnId: expected.turnId,
      itemId: "item-expiring",
      startedAtMs: Date.now(),
      grantRoot: null,
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.deepEqual(codex.responses, [
    { id: 7, result: { decision: "decline" } },
  ]);
  assert.equal(events.at(-1)?.type, "approval.resolved");
  assert.equal(events.at(-1)?.payload.status, "expired");
  assert.equal(
    service.respond(session(), String(events[0]?.payload.approvalId), "accept")
      .ok,
    false,
  );
  assert.equal(codex.responses.length, 1);
});

test("a delayed deadline callback cannot let an expired approval through", () => {
  let now = Date.now();
  const codex = new ApprovalCodex();
  let id = "";
  const service = new ApprovalService(
    codex,
    (_type, _session, payload) => {
      id = String(payload.approvalId);
    },
    { now: () => now },
  );
  service.handleRequest(
    session(),
    request("item/fileChange/requestApproval", {
      ...expected,
      itemId: "item-expired",
      startedAtMs: now,
    }),
  );
  now += 300_000;
  assert.equal(service.respond(session(), id, "decline").ok, false);
  assert.deepEqual(codex.responses, [
    { id: 7, result: { decision: "decline" } },
  ]);
});

test("an unavailable intent prevents an approval RPC and a later retry", () => {
  const codex = new ApprovalCodex();
  let id = "";
  const service = new ApprovalService(
    codex,
    (_type, _session, payload) => {
      id = String(payload.approvalId);
    },
    {
      store: {
        beginApprovalResponse() {
          throw new Error("unavailable");
        },
      },
    },
  );
  service.handleRequest(
    session(),
    request("item/fileChange/requestApproval", {
      ...expected,
      itemId: "item-intent",
      startedAtMs: Date.now(),
    }),
  );
  for (let attempt = 0; attempt < 2; attempt++)
    assert.equal(service.respond(session(), id, "decline").ok, false);
  assert.deepEqual(codex.responses, []);
  assert.equal(codex.rejections.length, 1);
});

test("a failed cancellation is not reported as cancelled and dispose sends no RPC", async () => {
  const codex = new ApprovalCodex();
  const statuses: unknown[] = [];
  let attempts = 0;
  codex.respondToServerRequest = () => {
    attempts++;
    throw new Error("closed transport");
  };
  const service = new ApprovalService(
    codex,
    (_type, _session, payload) => statuses.push(payload.status),
    { approvalTtlMs: 10 },
  );
  const pending = request("item/fileChange/requestApproval", {
    ...expected,
    itemId: "item-cancel",
    startedAtMs: Date.now(),
  });
  service.handleRequest(session(), pending);
  assert.equal(
    service.cancelPendingForTurn(session(), expected.turnId),
    "failed",
  );
  assert.equal(
    service.cancelPendingForTurn(session(), expected.turnId),
    "none",
  );
  service.handleRequest(session(), { ...pending, id: 8 });
  service.dispose();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(attempts, 1);
  assert.deepEqual(statuses, ["requested", "failed", "requested"]);
});

test("rejects a second unresolved approval for the same item", () => {
  const codex = new ApprovalCodex();
  const service = new ApprovalService(codex, () => undefined);
  const base = {
    threadId: expected.threadId,
    turnId: expected.turnId,
    itemId: "item-duplicate",
    startedAtMs: Date.now(),
    grantRoot: null,
  };
  service.handleRequest(
    session(),
    request("item/fileChange/requestApproval", base),
  );
  service.handleRequest(
    session(),
    request("item/fileChange/requestApproval", {
      ...base,
      itemId: "item-duplicate",
    }),
  );
  assert.deepEqual(codex.rejections.at(-1), {
    id: 7,
    code: -32600,
    message: "Duplicate pending approval item",
  });
  service.clearAll();
});
