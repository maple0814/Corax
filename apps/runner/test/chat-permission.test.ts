import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./fixtures/continuity.js";
import type { CodexAppServerPort } from "../src/codex/app-server.js";
test(
  "permission is scoped to the live carrier and included in the local receipt",
  { skip: process.platform !== "darwin" },
  async (t) => {
    const f = setup();
    t.after(f.cleanup);
    const instanceId = "codex:" + "a".repeat(32);
    f.agent.providerInstanceId = instanceId;
    const calls: unknown[] = [];
    const start = f.agent.startTurn.bind(f.agent);
    t.mock.method(
      f.agent,
      "startTurn",
      (...args: Parameters<CodexAppServerPort["startTurn"]>) => {
        calls.push(args[5]);
        return start(...(args.slice(0, 5) as Parameters<typeof start>));
      },
    );
    const r = f.launch();
    t.after(r.close);
    const { sessionId } = await r.send({
      type: "session.create",
      historySource: "corax",
    });
    assert(sessionId);
    const cmd = {
      type: "turn.send",
      sessionId,
      messageId: "one",
      text: "hello",
      historySource: "corax",
      main: "codex",
      permission: { mode: "auto", instanceId },
    } as const;
    const full = { mode: "full-access", instanceId } as const;
    assert.equal(
      (
        await r.send({
          ...cmd,
          permission: { ...full, instanceId: "codex:" + "b".repeat(32) },
        })
      ).error?.code,
      "capability_unavailable",
    );
    assert.equal(f.agent.threadStarts, 0);
    const initial = await r.send({
      ...cmd,
      messageId: "implicit",
      permission: undefined,
    });
    assert(initial.turnId);
    const nativeId = r.store.bindings.latest(sessionId)!.nativeId;
    r.request({
      id: 101,
      method: "item/commandExecution/requestApproval",
      params: {
        threadId: nativeId,
        turnId: initial.turnId,
        itemId: "command",
        command: "echo fixture",
        cwd: f.workspace,
        startedAtMs: Date.now(),
        availableDecisions: ["accept", "decline"],
      },
    });
    const asked = r.store
      .listEvents(sessionId, 0)
      .events.find((e) => e.type === "approval.requested");
    assert(asked);
    assert.equal(asked.payload.canAccept, false);
    assert(
      !(
        await r.send({
          type: "approval.respond",
          sessionId,
          approvalId: String(asked.payload.approvalId),
          decision: "accept",
        })
      ).ok,
    );
    r.finish(nativeId, initial.turnId);
    for (const [messageId, permission] of [
      ["one", cmd.permission],
      ["two", full],
      ["three", { mode: "approval-required", instanceId }],
    ] as const) {
      const receipt = await r.send({ ...cmd, messageId, permission });
      assert(receipt.turnId, JSON.stringify(receipt));
      r.finish(r.store.bindings.latest(sessionId)!.nativeId, receipt.turnId);
    }
    assert(!(await r.send({ ...cmd, permission: full })).ok);
    assert.deepEqual(calls, [
      "read-only",
      "auto",
      "full-access",
      "approval-required",
    ]);
    assert.equal(f.agent.threadStarts, 1);
  },
);

test(
  "full access forwards a bound browser confirmation once and cancels unsupported data requests",
  { skip: process.platform !== "darwin" },
  async (t) => {
    const f = setup();
    t.after(f.cleanup);
    const instanceId = "codex:" + "c".repeat(32);
    f.agent.providerInstanceId = instanceId;
    const replies = t.mock.method(f.agent, "respondToServerRequest");
    const r = f.launch();
    t.after(r.close);
    const { sessionId } = await r.send({
      type: "session.create",
      historySource: "corax",
    });
    assert(sessionId);
    const { turnId } = await r.send({
      type: "turn.send",
      sessionId,
      historySource: "corax",
      messageId: "m",
      main: "codex",
      text: "inspect",
      permission: { mode: "full-access", instanceId },
    });
    assert(turnId);
    const threadId = r.store.bindings.latest(sessionId)!.nativeId;
    const params = {
      threadId,
      turnId,
      serverName: "browser",
      mode: "form",
      message: "Allow access?",
      requestedSchema: { type: "object", properties: {} },
    };
    const method = "mcpServer/elicitation/request";
    r.request({ id: 31, method, params });
    assert.equal(replies.mock.callCount(), 0);
    const card = r.store
      .listEvents(sessionId, 0)
      .events.find((e) => e.type === "approval.requested");
    assert.equal(card?.payload.kind, "app_access");
    const answer = {
      type: "approval.respond",
      sessionId,
      approvalId: String(card.payload.approvalId),
      decision: "accept",
    } as const;
    assert((await r.send(answer)).ok);
    assert(!(await r.send(answer)).ok);
    assert.equal(replies.mock.callCount(), 1);
    assert.deepEqual(replies.mock.calls[0].arguments, [
      31,
      { action: "accept", content: {}, _meta: null },
    ]);
    r.request({
      id: 32,
      method,
      params: {
        ...params,
        requestedSchema: {
          type: "object",
          properties: { name: { type: "string" } },
        },
      },
    });
    assert.deepEqual(replies.mock.calls[1].arguments, [
      32,
      { action: "cancel", content: null, _meta: null },
    ]);
    r.finish(threadId, turnId);
  },
);
