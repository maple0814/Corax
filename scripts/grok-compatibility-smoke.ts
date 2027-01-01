import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  grokModel,
  isCoraxCommand,
  isCoraxEvent,
  providerTargets,
  record,
  relayProfile,
  supportedChatPermissions,
} from "@corax/protocol";
import { setup } from "../apps/runner/test/fixtures/continuity.js";
import { Providers } from "../apps/runner/src/providers/service.js";
import { codexResponse } from "./fixtures/codex-response.js";

const key = randomUUID();
const baseUrl = "https://offline.test/v1";
const vault = new Map<string, string>();
let providers!: Providers;
let nextFile: string | undefined;
let calls = 0;
let accounts = 0;
const endpoint: typeof fetch = async (url, options) => {
  assert.equal(
    new Headers(options?.headers).get("authorization"),
    "Bearer " + key,
  );
  if (String(url) === baseUrl + "/models")
    return Response.json({ data: [{ id: grokModel }, { id: "other" }] });
  if (String(url) === baseUrl + "/api-key") {
    accounts++;
    return Response.json({
      user_id: randomUUID(),
      team_id: randomUUID(),
      api_key_id: randomUUID(),
      acls: ["*"],
      api_key_blocked: false,
      api_key_disabled: false,
      user_blocked: false,
      team_blocked: false,
    });
  }
  assert.equal(String(url), baseUrl + "/responses");
  const body = String(options?.body);
  assert.ok(!body.includes("[corax-turn:"));
  const data: unknown = JSON.parse(body);
  assert.ok(record(data) && data.model === grokModel && data.stream === true);
  if (Array.isArray(data.input)) {
    assert.ok(
      Array.isArray(data.tools) &&
        data.tools.length === 1 &&
        record(data.tools[0]) &&
        data.tools[0].name === "write",
    );
  } else assert.equal(data.input, "Reply OK");
  calls++;
  const write = nextFile
    ? { name: "write", args: { file_path: nextFile, content: "approved" } }
    : false;
  nextFile = undefined;
  return new Response(codexResponse(grokModel, "Hi", write), {
    headers: { "content-type": "text/event-stream" },
  });
};
const fixture = setup(
  (path) =>
    (providers = new Providers(
      path,
      (id) => ({
        getPassword: () => vault.get(id) ?? null,
        setPassword: (value) => {
          vault.set(id, value);
        },
        deletePassword: () => vault.delete(id),
      }),
      endpoint,
    )),
);
const runner = fixture.launch();
try {
  const saved = await providers.command(
    {
      type: "provider.manage",
      action: "save",
      name: "Fixture",
      transport: "xai",
      key,
      baseUrl,
    },
    () => false,
  );
  assert.ok(saved.ok);
  const p = providers.settings().providers[0];
  assert.equal(calls, 0);
  const checked = await providers.command(
    {
      type: "provider.manage",
      action: "check-model",
      version: 1,
      id: p.id,
      model: grokModel,
      revision: p.routing!.revision,
      requestId: randomUUID(),
    },
    () => false,
  );
  assert.ok(checked.ok);
  const station = providers.settings().providers[0];
  const targets = providerTargets(station);
  assert.equal(targets.length, 1, JSON.stringify(station.routing?.checks));
  const main = targets[0].ref;
  const profile = relayProfile(station.routing, main);
  assert.ok(profile && profile.runtime === "grok-build");
  assert.deepEqual(supportedChatPermissions(profile), ["approval-required"]);
  const permission = {
    mode: "approval-required" as const,
    instanceId: profile.instanceId,
  };
  const { sessionId } = await runner.send({
    type: "session.create",
    historySource: "corax",
  });
  assert.ok(sessionId);
  const base = {
    type: "turn.send" as const,
    historySource: "corax" as const,
    sessionId,
    main,
    selection: { id: main },
    text: "Hi",
    messageId: randomUUID(),
  };
  assert.ok(
    !isCoraxCommand({
      ...base,
      permission: { ...permission, mode: "full-access" },
    }),
  );
  assert.equal(
    (
      await runner.send({
        ...base,
        permission: {
          ...permission,
          instanceId: "grok-build:" + "a".repeat(32),
        },
      })
    ).error?.code,
    "binding_changed",
  );
  assert.equal(calls, 1);
  for (const action of [
    "one",
    "two",
    "three",
    "accept",
    "decline",
    "stop",
    "cold",
  ] as const) {
    const tool =
      action === "accept" || action === "decline" || action === "stop";
    const file = join(fixture.workspace, action + ".txt");
    const before: number = calls;
    if (tool) nextFile = file;
    const preview: import("@corax/protocol").Handoff | undefined = (
      await runner.send({
        type: "agent.handoff",
        target: main,
        sessionId,
        historySource: "corax",
        continuation: permission,
      })
    ).handoff;
    if (["two", "three", "accept", "decline"].includes(action))
      assert.equal(preview?.live, true);
    if (action === "cold") assert.ok(!preview?.live);
    const command = {
      ...base,
      messageId: randomUUID(),
      permission,
      text: tool ? "Write " + action + ".txt" : "Hello " + action,
      ...(preview?.live || preview?.summary ? { handoff: preview.digest } : {}),
    };
    assert.ok(isCoraxCommand(command));
    const reply = await runner.send(command);
    assert.ok(reply.turnId, reply.error?.code);
    const started = Date.now();
    let asked = false;
    for (;;) {
      const events: import("@corax/protocol").CoraxEvent[] = runner.store
        .listEvents(sessionId, 0)
        .events.filter((e) => e.turnId === reply.turnId);
      assert.ok(events.every(isCoraxEvent));
      const approval = events.find((e) => e.type === "approval.requested");
      if (approval && !asked) {
        assert.equal(approval.payload.kind, "native_tool");
        assert.ok(String(approval.payload.reason).includes(action + ".txt"));
        assert.ok(!existsSync(file));
        asked = true;
        if (action === "stop")
          assert.ok(
            (await runner.send({ type: "turn.interrupt", sessionId })).ok,
          );
        else {
          assert.ok(action === "accept" || action === "decline");
          const answer = {
            type: "approval.respond" as const,
            sessionId,
            approvalId: String(approval.payload.approvalId),
            decision: action,
          };
          assert.ok((await runner.send(answer)).ok);
          assert.ok(!(await runner.send(answer)).ok);
        }
      }
      const terminal = events.find((e) =>
        ["turn.completed", "turn.interrupted", "turn.failed"].includes(e.type),
      );
      if (terminal) {
        console.log(
          action,
          terminal.type,
          terminal.payload.code,
          "asked",
          asked,
          "requests",
          calls - before,
        );
        assert.equal(
          terminal.type,
          action === "decline" || action === "stop"
            ? "turn.interrupted"
            : "turn.completed",
        );
        assert.equal(asked, tool);
        assert.equal(existsSync(file), action === "accept");
        if (action === "accept")
          assert.equal(readFileSync(file, "utf8"), "approved");
        if (terminal.type === "turn.completed")
          assert.ok(events.some((e) => e.type === "message.delta"));
        assert.equal(calls - before, action === "accept" ? 2 : 1);
        if (action === "three") assert.equal(accounts, 2);
        break;
      }
      assert.ok(Date.now() - started < 30000, "Timed out waiting for Grok");
      await delay(25);
    }
  }
} finally {
  await providers.drainSessions();
  runner.close();
  fixture.cleanup();
}
