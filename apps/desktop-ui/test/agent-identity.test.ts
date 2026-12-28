import assert from "node:assert/strict";
import test from "node:test";
import type { ProviderSettings } from "@corax/protocol";
import {
  identityForTurn,
  identityForInstance,
  markForModelRef,
  markForProvider,
  markForRuntime,
} from "../src/features/providers/agent-identity.js";

const settings: ProviderSettings = {
  providers: [
    {
      id: "11111111-1111-4111-8111-111111111111",
      name: "DeepSeek",
      baseUrl: "https://api.example.test/v1",
      models: ["ds-pro"],
    },
    {
      id: "22222222-2222-4222-8222-222222222222",
      name: "智谱 AI",
      baseUrl: "https://api.example.test/v1",
      models: ["glm-model"],
    },
    {
      id: "33333333-3333-4333-8333-333333333333",
      name: "Local API",
      baseUrl: "https://api.example.test/v1",
      models: ["deepseek-named-model"],
    },
  ],
  plan: "",
  exec: "",
  pending: false,
};

test("maps explicit provider and runtime identities to marks", () => {
  assert.equal(markForRuntime("codex"), "codex");
  assert.equal(markForRuntime("claude"), "claude");
  assert.equal(markForRuntime("api"), "api");
  assert.equal(markForProvider("DeepSeek"), "deepseek");
  assert.equal(markForProvider("智谱 AI"), "glm");
  assert.equal(markForProvider("Anthropic"), "api");
  assert.equal(markForProvider("Local API"), "api");
});

test("shows Claude Code only for a recorded Claude harness", () => {
  assert.deepEqual(
    identityForInstance(
      { fact: { harness: "claude-code" }, api: false },
      settings,
      {
        codex: "Codex",
        claude: "Claude Code",
        api: "API Agent",
        unknown: "Unknown",
      },
    ),
    { kind: "claude", label: "Claude Code" },
  );
  assert.equal(
    identityForInstance(
      { api: true, connectionId: "11111111-1111-4111-8111-111111111111" },
      settings,
      {
        codex: "Codex",
        claude: "Claude Code",
        api: "API Agent",
        unknown: "Unknown",
      },
    ).kind,
    "deepseek",
  );
});

test("does not guess provider from model text or an unknown connection", () => {
  assert.equal(markForModelRef("api:deepseek", settings), "deepseek");
  assert.equal(
    markForModelRef(
      "remote:33333333-3333-4333-8333-333333333333:deepseek-named-model",
      settings,
    ),
    "api",
  );
  assert.equal(
    markForModelRef(
      "remote:44444444-4444-4444-8444-444444444444:glm-model",
      settings,
    ),
    "unknown",
  );
});

test("timeline identity requires a unique main turn and a recorded API connection", () => {
  const labels = {
    codex: "Codex",
    claude: "Claude Code",
    api: "API Agent",
    unknown: "Unknown",
  };
  assert.deepEqual(
    identityForTurn(
      "turn-api",
      [
        {
          role: "main",
          turn: "turn-api",
          api: true,
          connectionId: "11111111-1111-4111-8111-111111111111",
        },
      ],
      settings,
      labels,
    ),
    { kind: "deepseek", label: "DeepSeek" },
  );
  assert.deepEqual(
    identityForTurn(
      "turn-unbound",
      [
        {
          role: "main",
          turn: "turn-unbound",
          api: true,
        },
      ],
      settings,
      labels,
    ),
    { kind: "unknown", label: "Unknown" },
  );
  assert.deepEqual(
    identityForTurn(
      "turn-child",
      [{ role: "child", turn: "turn-child", api: true }],
      settings,
      labels,
    ),
    { kind: "unknown", label: "Unknown" },
  );
});
