import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  antigravityModel,
  isCoraxCommand,
  isCoraxEvent,
  providerTargets,
  record,
  relayProfile,
  grokModel,
  type CliAgent,
  type ProviderTransport,
} from "@corax/protocol";
import { setup } from "../apps/runner/test/fixtures/continuity.js";
import { Providers } from "../apps/runner/src/providers/service.js";

import { codexResponse } from "./fixtures/codex-response.js";
import type { CliScope } from "../apps/runner/src/codex/relay.js";

class IsolatedProviders extends Providers {
  override attachWorkspace(scope: CliScope) {
    const codexUserHome = join(scope.workspace, "fixture-codex");
    mkdirSync(codexUserHome, { recursive: true });
    super.attachWorkspace({ ...scope, codexUserHome });
  }
}
const sites: {
  name: string;
  model: string;
  transport?: ProviderTransport;
  key: string;
}[] = [
  { name: "codex", model: "gpt-5.4", key: randomUUID() },
  {
    name: "claude",
    model: "claude-sonnet-4-6",
    transport: "anthropic",
    key: randomUUID(),
  },
  {
    name: "google",
    model: antigravityModel,
    transport: "gemini",
    key: randomUUID(),
  },
  { name: "grok", model: grokModel, transport: "xai", key: randomUUID() },
];
const vault = new Map<string, string>();
let providers!: Providers;
const sent: string[] = [];
let step = 0;
const endpoint: typeof fetch = async (url, options) => {
  const address = new URL(String(url));
  const site = sites.find((s) => s.name + ".test" === address.host);
  assert.ok(site);
  const { model, transport, key } = site;
  const gemini = transport === "gemini";
  if (address.pathname.endsWith("/models"))
    return Response.json({ data: [{ id: model }, { id: "unselected" }] });
  if (!transport && address.pathname === "/v1/messages")
    return new Response(null, { status: 404 });
  const headers = new Headers(options?.headers);
  assert.ok(
    gemini
      ? headers.get("x-goog-api-key") === key
      : transport === "anthropic"
        ? headers.get("x-api-key") === key
        : headers.get("authorization") === "Bearer " + key,
  );
  if (transport === "xai" && address.pathname === "/v1/api-key")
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
  const body = String(options?.body);
  assert.ok(
    !body.includes("[corax-turn:") && !sites.some((s) => body.includes(s.key)),
  );
  const payload: unknown = JSON.parse(body);
  assert.ok(record(payload));
  if (gemini)
    assert.equal(
      address.pathname,
      "/v1beta/models/" + model + ":streamGenerateContent",
    );
  else {
    assert.equal(payload.model, model);
    assert.equal(
      address.pathname,
      transport === "anthropic" ? "/v1/messages" : "/v1/responses",
    );
  }
  if (step) {
    sent.push(site.name);
    assert.ok(body.includes("question-" + step));
    if (step > 1) assert.ok(body.includes("answer-" + (step - 1)));
  }
  const assistantText = "answer-" + step;
  if (!transport || transport === "xai")
    return new Response(codexResponse(model, assistantText, false), {
      headers: { "content-type": "text/event-stream" },
    });
  const events = gemini
    ? [
        {
          modelVersion: model,
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ text: assistantText }],
              },
              finishReason: "STOP",
              index: 0,
            },
          ],
          usageMetadata: {
            promptTokenCount: 5,
            candidatesTokenCount: 1,
            totalTokenCount: 6,
          },
        },
      ]
    : [
        {
          type: "message_start",
          message: {
            id: "msg_" + randomUUID(),
            type: "message",
            role: "assistant",
            content: [],
            model,
            stop_reason: null,
            stop_sequence: null,
            usage: { input_tokens: 5, output_tokens: 0 },
          },
        },
        {
          type: "content_block_start",
          index: 0,
          content_block: { type: "text", text: "" },
        },
        {
          type: "content_block_delta",
          index: 0,
          delta: { type: "text_delta", text: assistantText },
        },
        { type: "content_block_stop", index: 0 },
        {
          type: "message_delta",
          delta: {
            stop_reason: "end_turn",
            stop_sequence: null,
          },
          usage: { output_tokens: 1 },
        },
        { type: "message_stop" },
      ];
  return new Response(
    events
      .map(
        (e) =>
          ("type" in e ? "event: " + e.type + "\n" : "") +
          "data: " +
          JSON.stringify(e) +
          "\n\n",
      )
      .join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
};
const fixture = setup(
  (path) =>
    (providers = new IsolatedProviders(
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
  for (const site of sites) {
    const saved = await providers.command(
      {
        type: "provider.manage",
        action: "save",
        name: site.name,
        baseUrl:
          "https://" +
          site.name +
          ".test" +
          (site.transport === "gemini" ? "/v1beta/openai" : "/v1"),
        key: site.key,
        ...(site.transport ? { transport: site.transport } : {}),
      },
      () => false,
    );
    assert.ok(saved.ok);
    const p = providers.settings().providers.find((x) => x.name === site.name)!;
    const checked = await providers.command(
      {
        type: "provider.manage",
        action: "check-model",
        id: p.id,
        model: site.model,
        requestId: randomUUID(),
        revision: p.routing!.revision,
        version: 1,
      },
      () => false,
    );
    assert.ok(checked.ok);
  }
  const { sessionId } = await runner.send({
    type: "session.create",
    historySource: "corax",
  });
  assert.ok(sessionId);
  const sequence: CliAgent[] = [
    "codex",
    "claude-code",
    "gemini",
    "antigravity",
    "grok-build",
    "codex",
  ];
  for (const agent of sequence) {
    step++;
    const settings = providers.settings();
    const selected = settings.providers
      .flatMap(providerTargets)
      .find((item) => item.agent === agent);
    assert.ok(selected, agent);
    const main = selected.ref;
    const provider = providers.resolve(main)!.provider;
    const profile = relayProfile(provider.routing, main);
    assert.ok(profile);
    const permission = {
      mode: "approval-required" as const,
      instanceId: profile.instanceId,
    };
    const preview: import("@corax/protocol").Handoff | undefined = (
      await runner.send({
        type: "agent.handoff",
        sessionId,
        target: main,
        historySource: "corax",
        continuation: permission,
      })
    ).handoff;
    const command = {
      type: "turn.send" as const,
      sessionId,
      messageId: randomUUID(),
      historySource: "corax" as const,
      main,
      permission,
      selection: { id: main },
      text: "question-" + step,
    };
    assert.ok(isCoraxCommand(command));
    if (step > 1) {
      assert.ok(
        preview?.summary.includes("answer-" + (step - 1)) && !preview.live,
      );
      const declined = await runner.send({
        ...command,
        messageId: randomUUID(),
      });
      assert.equal(declined.error?.code, "handoff_required");
      assert.equal(sent.length, step - 1);
    }
    const result = await runner.send({
      ...command,
      ...(preview?.summary ? { handoff: preview.digest } : {}),
    });
    assert.ok(result.turnId, result.error?.code);
    const start = Date.now();
    for (;;) {
      const events: import("@corax/protocol").CoraxEvent[] = runner.store
        .listEvents(sessionId, 0)
        .events.filter((e) => e.turnId === result.turnId);
      assert.ok(events.every(isCoraxEvent));
      const terminal = events.find((e) =>
        ["turn.completed", "turn.failed", "turn.interrupted"].includes(e.type),
      );
      if (terminal) {
        console.log(
          step,
          agent,
          terminal.type,
          terminal.payload.code,
          sent.length,
        );
        assert.equal(terminal.type, "turn.completed");
        assert.equal(sent.length, step);
        assert.equal(sent.at(-1), provider.name);
        assert.equal(
          events.find((e) => e.type === "turn.started")?.payload.main,
          main,
        );
        break;
      }
      assert.ok(Date.now() - start < 45000);
      await delay(30);
    }
  }
} finally {
  await providers.drainSessions();
  runner.close();
  fixture.cleanup();
}
