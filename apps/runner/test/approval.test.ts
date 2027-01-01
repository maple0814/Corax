import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  allowOnce: true,
  threadId: "thread-1",
  turnId: "turn-1",
  workspace: "/tmp/corax-workspace",
};

class ApprovalCodex extends EventEmitter implements CodexAppServerPort {
  readonly identity = {
    pid: process.pid,
    processGroupId: null,
    version: "0.177.4",
    cwd: tmpdir(),
    startedAt: new Date().toISOString(),
    executable: "fixture",
    parentPid: process.ppid,
  };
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
    turnAgent: { main: "codex" },
    nativeApprovalEligible: true,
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

test("an explicit accept keeps a cancel option from disabling the allow action", () => {
  const accepted = decodeApprovalRequest(
    request("item/commandExecution/requestApproval", {
      threadId: expected.threadId,
      turnId: expected.turnId,
      itemId: "item-command-cancel",
      startedAtMs: Date.now(),
      kind: "command",
      command: "printf fixture > result.txt",
      cwd: expected.workspace,
      availableDecisions: [
        "accept",
        { acceptWithExecpolicyAmendment: { execpolicy_amendment: [] } },
        "cancel",
      ],
    }),
    expected,
    () => "approval-command-cancel",
  );
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.equal(accepted.value.canAccept, true);
  assert.equal(accepted.value.onlyDecision, undefined);
  assert.deepEqual(accepted.value.availableDecisions, ["accept", "cancel"]);
  assert.equal(canRespondToApproval(accepted.value, "decline"), false);
  assert.equal(canRespondToApproval(accepted.value, "cancel"), true);
});

test("command approval accepts a canonical alias of the selected workspace", () => {
  const root = mkdtempSync(join(tmpdir(), "corax-approval-workspace-"));
  const alias = `${root}-alias`;
  try {
    symlinkSync(root, alias, process.platform === "win32" ? "junction" : "dir");
    const params = {
      threadId: expected.threadId,
      turnId: expected.turnId,
      itemId: "item-command-alias",
      startedAtMs: Date.now(),
      kind: "command",
      command: "printf fixture > result.txt",
      cwd: alias,
      environmentId: "local",
      availableDecisions: ["accept", "decline", "cancel"],
    };
    const accepted = decodeApprovalRequest(
      request("item/commandExecution/requestApproval", params),
      { ...expected, workspace: realpathSync(root) },
      () => "approval-command-alias",
    );
    assert.equal(accepted.ok, true);
    if (!accepted.ok) return;
    assert.equal(accepted.value.canAccept, true);
    assert.equal(accepted.value.cwd, realpathSync(root));
  } finally {
    unlinkSync(alias);
    rmSync(root, { recursive: true, force: true });
  }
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
    message: "Duplicate approval request ID",
  });
  service.clearAll();
});

function restricted(id: number, availableDecisions: unknown) {
  return {
    id,
    method: "item/commandExecution/requestApproval",
    params: {
      ...expected,
      command: "fixture",
      cwd: expected.workspace,
      kind: "command",
      startedAtMs: 1,
      itemId: `item-${id}`,
      availableDecisions,
    },
  };
}

test("command callbacks require a bounded explicit non-grant option", () => {
  for (const options of [
    undefined,
    null,
    [],
    ["accept", "acceptForSession"],
    [{}],
    ["decline", 1],
    "decline",
    Array(33).fill("cancel"),
  ]) {
    assert.deepEqual(
      decodeApprovalRequest(restricted(1, options), expected, () => "a"),
      { ok: false, code: "approval_invalid_params" },
    );
  }
});

test("conflicting workspace, hidden commands and added permissions cannot be approved", () => {
  for (const [method, patches] of [
    [
      "item/fileChange/requestApproval",
      [
        { cwd: "/another" },
        { command: "other" },
        { additionalPermissions: {} },
      ],
    ],
    [
      "item/commandExecution/requestApproval",
      [
        { cwd: "." },
        { grantRoot: "/another" },
        { command: "   " },
        { command: "echo token=hidden" },
        { command: "echo a\rb" },
      ],
    ],
  ] as const) {
    for (const patch of patches) {
      const command = method.includes("commandExecution");
      const decoded = decodeApprovalRequest(
        request(method, {
          threadId: expected.threadId,
          turnId: expected.turnId,
          itemId: "i",
          startedAtMs: 1,
          availableDecisions: ["accept", "cancel"],
          ...(command && {
            cwd: process.cwd(),
            kind: "command",
            command: "echo ok",
          }),
          ...patch,
        }),
        { ...expected, workspace: process.cwd() },
        () => "a",
      );
      assert(decoded.ok);
      assert.deepEqual(decoded.value.availableDecisions, ["cancel"]);
      assert.equal(decoded.value.canAccept, false);
    }
  }
});

test("approval eligibility is checked both when the card opens and immediately before an allow response", (t) => {
  const codex = new ApprovalCodex();
  const cards: Record<string, unknown>[] = [];
  const service = new ApprovalService(codex, (type, _session, payload) => {
    if (type === "approval.requested") cards.push(payload);
  });
  t.after(() => service.dispose());
  const active = session();
  const open = () => {
    service.handleRequest(
      active,
      restricted(cards.length + 1, ["accept", "decline"]),
    );
    return cards.at(-1)!;
  };
  const first = open();
  assert.equal(first.canAccept, true);
  active.status = "interrupt_requested";
  assert.equal(
    service.respond(active, String(first.approvalId), "accept").ok,
    false,
  );
  const stopping = open();
  active.status = "running";
  active.nativeApprovalEligible = undefined;
  const unverified = open();
  active.nativeApprovalEligible = true;
  codex.identity.version = "unknown";
  assert.equal(
    service.respond(active, String(first.approvalId), "accept").ok,
    false,
  );
  const unknownVersion = open();
  codex.identity.version = "0.177.4";
  for (const card of [stopping, unverified, unknownVersion]) {
    assert.deepEqual(card.availableDecisions, ["decline"]);
    assert.equal(
      service.respond(active, String(card.approvalId), "accept").ok,
      false,
    );
  }
  assert.deepEqual(codex.responses, []);
});

test("mixed callbacks never partially cancel; expiry cannot answer an unavailable action", (t) => {
  let now = 100;
  const codex = new ApprovalCodex();
  const events: Record<string, unknown>[] = [];
  const service = new ApprovalService(
    codex,
    (_type, _session, payload) => events.push(payload),
    { now: () => now },
  );
  t.after(() => service.dispose());
  const active = session();
  service.handleRequest(active, restricted(1, ["cancel"]));
  service.handleRequest(active, restricted(2, ["decline", "acceptForSession"]));
  const [cancel, decline] = events.map((e) => String(e.approvalId));
  assert.equal(service.cancelPendingForTurn(active, expected.turnId), "none");
  assert.equal(service.respond(active, cancel, "decline").ok, false);
  assert.equal(service.respond(active, decline, "cancel").ok, false);
  assert.deepEqual(codex.responses, []);
  now += 300000;
  for (const id of [cancel, decline])
    assert.equal(service.respond(active, id, "cancel").ok, false);
  assert.deepEqual(
    codex.rejections.map((r) => [r.id, r.code]),
    [[1, -32000]],
  );
  assert.deepEqual(codex.responses, [
    { id: 2, result: { decision: "decline" } },
  ]);
  assert.deepEqual(
    events.map((e) => [e.status, e.onlyDecision, e.decision]),
    [
      ["requested", "cancel", undefined],
      ["requested", "decline", undefined],
      ["expired", "cancel", undefined],
      ["expired", "decline", "decline"],
    ],
  );
});

test("asymmetric native choices survive local narrowing and shutdown", (t) => {
  let now = 100;
  const codex = new ApprovalCodex();
  const events: Record<string, unknown>[] = [];
  const service = new ApprovalService(
    codex,
    (_type, _session, payload) => events.push(payload),
    { now: () => now },
  );
  t.after(() => service.dispose());
  const active = session();
  service.handleRequest(active, restricted(10, ["accept", "cancel"]));
  service.handleRequest(active, restricted(11, ["accept", "decline"]));
  const widened = restricted(12, ["accept", "cancel"]);
  service.handleRequest(active, {
    ...widened,
    params: { ...widened.params, additionalPermissions: { network: {} } },
  });
  const [cancel, decline, narrowed] = events.map((e) => String(e.approvalId));
  assert.deepEqual(
    events.map((e) => e.availableDecisions),
    [["accept", "cancel"], ["accept", "decline"], ["cancel"]],
  );
  assert.equal(service.cancelPendingForTurn(active, expected.turnId), "none");
  assert.equal(service.respond(active, cancel, "decline").ok, false);
  assert.equal(service.respond(active, decline, "cancel").ok, false);
  assert.equal(service.respond(active, narrowed, "accept").ok, false);
  assert.deepEqual(codex.responses, []);
  assert.equal(service.respond(active, decline, "accept").ok, true);
  now += 300000;
  for (const id of [cancel, narrowed])
    assert.equal(service.respond(active, id, "cancel").ok, false);
  assert.deepEqual(codex.responses, [
    { id: 11, result: { decision: "accept" } },
  ]);
  assert.deepEqual(
    codex.rejections.map((r) => r.id),
    [10, 12],
  );
});

test("a long active turn cannot reuse an evicted RPC ID, and its limit resets on the next turn", (t) => {
  const codex = new ApprovalCodex();
  const active = session();
  const ids: string[] = [];
  const service = new ApprovalService(codex, (type, _session, payload) => {
    if (type === "approval.requested") ids.push(String(payload.approvalId));
  });
  t.after(() => service.dispose());
  const ask = (id: string | number, itemId = "same") =>
    service.handleRequest(active, {
      id,
      method: "item/fileChange/requestApproval",
      params: {
        threadId: active.threadId,
        turnId: active.activeTurnId,
        itemId,
        startedAtMs: 1,
      },
    });
  const finish = () =>
    assert.equal(service.respond(active, ids.at(-1)!, "decline").ok, true);
  for (let i = 0; i < 257; i++) {
    ask(i);
    finish();
  }
  ask(0);
  assert.equal(ids.length, 257);
  assert.equal(codex.rejections.at(-1)?.code, -32600);
  ask("0");
  finish();
  assert.equal(codex.responses.at(-1)?.id, "0");
  for (let i = 258; i < 512; i++) {
    ask(i);
    finish();
  }
  ask(512);
  assert.equal(codex.rejections.at(-1)?.code, -32000);
  assert.equal(ids.length, 512);
  assert.equal(codex.responses.length, 512);
  service.settleTurn(active.id, active.activeTurnId!);
  active.activeTurnId = "next";
  ask(512);
  finish();
  assert.equal(ids.length, 513);
  assert.equal(new Set(ids).size, 513);
});

test("an old pending approval does not pin all newer resolved details in memory", (t) => {
  const codex = new ApprovalCodex();
  const active = session();
  const ids: string[] = [];
  const service = new ApprovalService(codex, (type, _session, payload) => {
    if (type === "approval.requested") ids.push(String(payload.approvalId));
  });
  t.after(() => service.dispose());
  for (let id = 0; id < 260; id++) {
    service.handleRequest(active, {
      id,
      method: "item/fileChange/requestApproval",
      params: {
        threadId: active.threadId,
        turnId: active.activeTurnId,
        itemId: `i${id}`,
        startedAtMs: 1,
      },
    });
    if (id) assert.equal(service.respond(active, ids[id], "decline").ok, true);
  }
  assert.deepEqual(service.respond(active, ids[1], "cancel").error, {
    code: "approval_not_found",
    message: "Approval request was not found",
  });
  assert.equal(service.respond(active, ids[0], "cancel").ok, true);
  assert.equal(codex.responses.length, 260);
});
