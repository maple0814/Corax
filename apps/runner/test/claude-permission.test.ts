import { createDevInstance } from "../src/isolation/manifest.js";
import { createRunnerAssetRegistry } from "../src/server/runner-assets.js";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { isCoraxCommand, isCoraxEvent, remoteRef } from "@corax/protocol";
import { setup } from "./fixtures/continuity.js";
import { Providers } from "../src/providers/service.js";
import { claudeMode } from "../src/claude/runtime.js";
const model = "claude-sonnet-4-5";
function messages(tool: boolean) {
  const event = (type: string, rest: object = {}) =>
    `event: ${type}\ndata: ${JSON.stringify({ type, ...rest })}\n\n`;
  return new Response(
    event("message_start", {
      message: {
        type: "message",
        id: "msg_1",
        role: "assistant",
        content: [],
        model,
        usage: { input_tokens: 20, output_tokens: 1 },
      },
    }) +
      event("content_block_start", {
        index: 0,
        content_block: tool
          ? { type: "tool_use", id: "toolu_1", name: "Bash", input: {} }
          : { type: "text", text: "" },
      }) +
      event("content_block_delta", {
        index: 0,
        delta: tool
          ? {
              type: "input_json_delta",
              partial_json: JSON.stringify({
                command: "printf test > test.txt",
              }),
            }
          : { type: "text_delta", text: "ORCHID" },
      }) +
      event("content_block_stop", { index: 0 }) +
      event("message_delta", {
        delta: {
          stop_reason: tool ? "tool_use" : "end_turn",
          stop_sequence: null,
        },
        usage: { output_tokens: 12 },
      }) +
      event("message_stop"),
    { headers: { "content-type": "text/event-stream" } },
  );
}
test("Claude restricted access never escalates or changes Plan", () => {
  assert.equal(claudeMode("full-access", false, true), "default");
  assert.equal(claudeMode("full-access", true), "plan");
  assert.equal(claudeMode("auto", false, true), "default");
});
test(
  "local Claude Code with fixture Messages: supervised approval, denial, Plan, resume, interrupt and modes",
  { skip: process.env.CORAX_TEST_CLAUDE_LOCAL !== "1", timeout: 60000 },
  async (t) => {
    let key: string | undefined;
    let calls = 0,
      plan = false;
    const prompts: string[] = [];
    const f = setup(
      (path) =>
        new Providers(
          path,
          () => ({
            getPassword: () => key ?? null,
            setPassword: (v) => {
              key = v;
            },
            deletePassword: () => false,
          }),
          async (url, init) => {
            const headers = new Headers(init?.headers);
            assert(headers.has("x-api-key") && !headers.has("authorization"));
            if (String(url).endsWith("/models"))
              return Response.json({ data: [{ id: model }] });
            assert.equal(String(url), "https://fixture.invalid/v1/messages");
            const body = JSON.parse(String(init?.body));
            assert.equal(body.model, model);
            if (body.max_tokens === 8) return messages(false);
            if (plan)
              assert(
                !body.tools.some((v: { name: string }) => v.name === "Bash"),
              );
            prompts.push(JSON.stringify(body.messages));
            return messages(++calls === 1 && !plan);
          },
        ),
    );

    const assets = createRunnerAssetRegistry(
      createDevInstance({
        projectRoot: f.workspace,
        workspace: f.workspace,
        coraxVersion: "0.9.0",
      }),
      "0.9.0",
    );
    const r = f.launch(assets);
    t.after(() => {
      r.close();
      f.cleanup();
    });

    const { providers } = await r.send({
      type: "provider.manage",
      action: "save",
      name: "Reader",
      transport: "anthropic",
      baseUrl: "https://fixture.invalid/v1",
      key: randomUUID(),
    });
    assert(providers);
    const { sessionId } = await r.send({
      type: "session.create",
      historySource: "corax",
    });
    assert(sessionId);
    const connection = providers.providers[0];
    const checked = await r.send({
      type: "provider.manage",
      action: "check-model",
      model,
      version: 1,
      id: connection.id,
      revision: connection.routing!.revision,
      requestId: randomUUID(),
    });
    const claudeProfile =
      checked.providers?.providers[0].routing?.claudeProfile;
    assert(claudeProfile);
    const main = remoteRef(connection.id, model, "claude-code");
    const file = join(f.workspace, "test.txt");
    const events = () => r.store.listEvents(sessionId, 0).events;
    for (const [mode, decision] of [
      ["approval-required", "decline"],
      ["approval-required", "accept"],
      ["auto-accept-edits", "none"],
      ["auto", "decline"],
      ["full-access", "none"],
      ["full-access", "plan"],
      ["approval-required", "stop"],
    ] as const) {
      calls = 0;
      plan = decision === "plan";
      const preview = await r.send({
        type: "agent.handoff",
        sessionId,
        target: main,
        historySource: "corax",
      });
      const command = {
        type: "turn.send",
        sessionId,
        main,
        historySource: "corax",
        messageId: randomUUID(),
        text: plan ? "/plan inspect" : "inspect",
        permission: { mode, instanceId: claudeProfile.instanceId },
        ...(preview.handoff?.summary
          ? { handoff: preview.handoff.digest }
          : {}),
      } as const;
      assert(isCoraxCommand(command));
      const receipt = await r.send(command);
      assert(receipt.turnId, JSON.stringify(receipt));
      const own = () => events().filter((e) => e.turnId === receipt.turnId);
      let asked = false;
      for (let i = 0; i < 450; i++) {
        const card = own().find((e) => e.type === "approval.requested");
        if (card && !asked) {
          asked = true;
          assert.equal(card.payload.kind, "claude_tool");
          assert.match(String(card.payload.reason), /printf test/);
          if (decision === "stop")
            assert((await r.send({ type: "turn.interrupt", sessionId })).ok);
          else {
            if (decision !== "accept" && decision !== "decline") {
              await r.send({ type: "turn.interrupt", sessionId });
              assert.fail("Unexpected approval in " + mode);
            }
            const response = {
              type: "approval.respond",
              sessionId,
              decision,
              approvalId: String(card.payload.approvalId),
            } as const;
            const decisionResult = await r.send(response);
            assert(decisionResult.ok, JSON.stringify(decisionResult));
            assert(!(await r.send(response)).ok);
          }
        }
        if (
          own().some((e) =>
            ["turn.completed", "turn.interrupted", "turn.failed"].includes(
              e.type,
            ),
          )
        )
          break;
        await wait(20);
      }
      const terminal = own().at(-1);
      assert.equal(
        terminal?.type,
        decision === "stop" ? "turn.interrupted" : "turn.completed",
        JSON.stringify([mode, decision, calls, terminal?.payload]),
      );
      assert.equal(asked, ["accept", "decline", "stop"].includes(decision));
      assert.equal(
        existsSync(file),
        decision === "accept" || decision === "none",
      );
      if (existsSync(file)) unlinkSync(file);
      if (mode === "auto")
        assert.equal(terminal.payload.chatPermission, "approval-required");
      if (preview.handoff?.summary)
        assert(prompts.at(-calls)?.includes("ORCHID"));
      assert(own().every((e) => isCoraxEvent(e)));
      assert.equal(f.agent.threadStarts, 0);
    }
    const group = r.store.findSession(f.workspace, sessionId)!;
    const history = r.store.transcriptPage(
      f.workspace,
      sessionId,
      group.threadId,
    );
    const anchor = history.messages.find(
      (m) => m.role === "assistant" && !m.incomplete,
    )!;
    const branch = await r.send({
      type: "desk.action",
      request: {
        kind: "fork",
        mode: "branch",
        anchor: {
          group: sessionId,
          thread: group.threadId,
          message: anchor.id,
          seq: anchor.firstSeq,
        },
      },
    });
    assert(branch.desk?.kind === "fork");
    const child = branch.desk.group;
    const preview = await r.send({
      type: "agent.handoff",
      sessionId: child,
      target: main,
      historySource: "corax",
    });
    assert(preview.handoff);
    assert(preview.handoff.summary.includes("ORCHID"));
    assert(!preview.handoff.summary.includes("/plan inspect"));
    const result = await r.send({
      type: "turn.send",
      sessionId: child,
      main,
      historySource: "corax",
      messageId: randomUUID(),
      text: "branch-check",
      handoff: preview.handoff.digest,
      permission: {
        mode: "approval-required",
        instanceId: claudeProfile.instanceId,
      },
    });
    assert(result.turnId, JSON.stringify(result.error));
    for (
      let i = 0;
      i < 450 &&
      !r.store
        .listEvents(child, 0)
        .events.some((e) => e.type === "turn.completed");
      i++
    )
      await wait(20);
    assert(
      r.store
        .listEvents(child, 0)
        .events.some((e) => e.type === "turn.completed"),
    );
    assert(
      prompts.at(-1)?.includes("ORCHID") &&
        prompts.at(-1)?.includes("branch-check") &&
        !prompts.at(-1)?.includes("/plan inspect"),
    );
    const resources = assets.instance.manifest.assets.filter((a) =>
      a.assetId.includes(":claude:"),
    );
    assert.equal(resources.length, 24);
    assert(
      resources.every((a) => a.status === "removed"),
      JSON.stringify(resources.map((a) => [a.assetType, a.status])),
    );
    const cleanup = assets.cleanup();
    assert(cleanup.removed, JSON.stringify(cleanup));
  },
);
