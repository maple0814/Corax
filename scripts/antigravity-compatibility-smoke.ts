import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  antigravityModel,
  isCoraxCommand,
  isCoraxEvent,
  providerTargets,
  record,
  relayProfile,
  supportedChatPermissions,
} from "@corax/protocol";
import { setup } from "../apps/runner/test/fixtures/continuity.js";
import { Providers } from "../apps/runner/src/providers/service.js";

const key = randomUUID();
const baseUrl = "https://offline.test/v1beta/openai";
const vault = new Map<string, string>();
let providers!: Providers;
let action = "check";
let calls = 0;
const endpoint: typeof fetch = async (url, options) => {
  if (String(url) === baseUrl + "/models")
    return Response.json({ data: [{ id: antigravityModel }, { id: "other" }] });
  assert.equal(
    String(url),
    "https://offline.test/v1beta/models/" +
      antigravityModel +
      ":streamGenerateContent?alt=sse",
  );
  assert.equal(new Headers(options?.headers).get("x-goog-api-key"), key);
  const body = String(options?.body);
  const payload: unknown = JSON.parse(body);
  assert.ok(record(payload) && Array.isArray(payload.contents));
  assert.ok(
    !body.includes("[corax-turn:") &&
      !body.includes(key) &&
      !("tools" in payload),
  );
  if (action !== "check") {
    assert.ok(record(payload.generationConfig));
    assert.deepEqual(payload.generationConfig.thinkingConfig, {
      includeThoughts: true,
      thinkingLevel: "HIGH",
    });
    assert.ok(body.includes("Message " + action));
    if (action === "three") assert.ok(body.includes("Message two"));
  }
  calls++;
  if (action === "stop")
    return new Promise((_, reject) =>
      options?.signal?.addEventListener(
        "abort",
        () => reject(Error("cancelled")),
        { once: true },
      ),
    );
  const part =
    action === "tool"
      ? {
          functionCall: {
            name: "write_file",
            args: {
              Path: join(fixture.workspace, "unexpected.txt"),
              Content: "unexpected",
              Append: false,
              Overwrite: false,
            },
          },
        }
      : { text: "Reply " + action };
  return new Response(
    "data: " +
      JSON.stringify({
        modelVersion: antigravityModel,
        candidates: [
          { content: { role: "model", parts: [part] }, finishReason: "STOP" },
        ],
      }) +
      "\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );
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
      transport: "gemini",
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
      model: antigravityModel,
      revision: p.routing!.revision,
      requestId: randomUUID(),
    },
    () => false,
  );
  assert.ok(checked.ok);
  const station = providers.settings().providers[0];
  const targets = providerTargets(station).filter(
    (item) => item.agent === "antigravity",
  );
  assert.equal(targets.length, 1, JSON.stringify(station.routing?.checks));
  const main = targets[0].ref;
  const profile = relayProfile(station.routing, main);
  assert.ok(profile && profile.runtime === "antigravity");
  assert.deepEqual(supportedChatPermissions(profile), []);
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
          instanceId: "antigravity:" + "a".repeat(32),
        },
      })
    ).error?.code,
    "binding_changed",
  );
  assert.equal(calls, 1);
  for (action of ["one", "two", "three", "stop", "cold", "tool"]) {
    const preview: import("@corax/protocol").Handoff | undefined = (
      await runner.send({
        type: "agent.handoff",
        target: main,
        sessionId,
        historySource: "corax",
        continuation: permission,
      })
    ).handoff;
    if (["two", "three", "stop", "tool"].includes(action))
      assert.equal(preview?.live, true);
    if (action === "cold") assert.ok(!preview?.live);
    const command = {
      ...base,
      messageId: randomUUID(),
      permission,
      text: "Message " + action,
      ...(preview?.live || preview?.summary ? { handoff: preview.digest } : {}),
    };
    assert.ok(isCoraxCommand(command));
    const before: number = calls;
    const started = Date.now();
    const result = await runner.send(command);
    assert.ok(result.turnId, result.error?.code);
    let stopped = false;
    for (;;) {
      const events: import("@corax/protocol").CoraxEvent[] = runner.store
        .listEvents(sessionId, 0)
        .events.filter((e) => e.turnId === result.turnId);
      assert.ok(events.every(isCoraxEvent));
      assert.ok(!events.some((e) => e.type === "approval.requested"));
      if (action === "stop" && !stopped && calls > before) {
        stopped = true;
        assert.ok(
          (await runner.send({ type: "turn.interrupt", sessionId })).ok,
        );
      }
      const terminal = events.find((e) =>
        ["turn.completed", "turn.interrupted", "turn.failed"].includes(e.type),
      );
      if (terminal) {
        console.log(
          action,
          terminal.type,
          terminal.payload.code,
          calls - before,
          Date.now() - started,
        );
        assert.equal(
          terminal.type,
          action === "stop"
            ? "turn.interrupted"
            : action === "tool"
              ? "turn.failed"
              : "turn.completed",
        );
        assert.equal(calls - before, 1);
        assert.equal(
          events.find((e) => e.type === "turn.started")?.payload.chatPermission,
          "read-only",
        );
        if (terminal.type === "turn.completed")
          assert.ok(events.some((e) => e.type === "message.delta"));
        assert.ok(!existsSync(join(fixture.workspace, "unexpected.txt")));
        break;
      }
      assert.ok(Date.now() - started < 30000, "Timeout awaiting Antigravity");
      await delay(25);
    }
  }
} finally {
  await providers.drainSessions();
  runner.close();
  fixture.cleanup();
}
