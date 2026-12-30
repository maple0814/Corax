import assert from "node:assert/strict";
import test from "node:test";
import {
  classifyModelAgent,
  isLocalProviderInfo,
  isModelClassificationMap,
  isProviderInfo,
} from "../src/index.js";

test("native catalog IDs and classification keys cannot cross the remote routing boundary", () => {
  const model = "vendor/gpt-test[1m]";
  const modelAgents = { [model]: classifyModelAgent(model) };
  const local = {
    id: "codex",
    name: "Codex",
    version: "0.177.4",
    executable: "/bin/codex",
    models: [model],
    modelAgents,
  };
  assert.equal(isLocalProviderInfo(local), true);
  assert.equal(isModelClassificationMap(modelAgents, [model]), false);
  assert.equal(
    isProviderInfo({
      id: "11111111-1111-1111-1111-111111111111",
      name: "Remote",
      baseUrl: "https://example.test",
      models: [model],
    }),
    false,
  );
  assert.equal(isLocalProviderInfo({ ...local, models: ["gpt-test"] }), false);
  for (const id of ["remote:reserved", "api:deepseek", "has space"]) {
    assert.equal(
      isLocalProviderInfo({ ...local, models: [id], modelAgents: {} }),
      false,
    );
  }
});

test("classifies model IDs without binding the provider", () => {
  assert.equal(classifyModelAgent("gpt-6.2-sol").agentId, "codex");
  assert.equal(classifyModelAgent("OpenAI/GPT-6.3").agentId, "codex");
  assert.equal(classifyModelAgent("auto/gpt-6.3-astra").agentId, "codex");
  assert.equal(classifyModelAgent("sunhub/SOL-v2").agentId, "codex");
  assert.equal(classifyModelAgent("claude-4.5-sonnet").agentId, "claude-code");
  assert.equal(
    classifyModelAgent("anthropic:claude-4.5-opus").agentId,
    "claude-code",
  );
  assert.equal(classifyModelAgent("DeepSeek-V4").agentId, "deepseek");
  assert.equal(classifyModelAgent("KIMI-K2").agentId, "kimi");
  assert.equal(classifyModelAgent("glm-5").agentId, "glm");
  assert.equal(classifyModelAgent("genimi-3.8-flash").agentId, "gemini");
  assert.equal(classifyModelAgent("gork-4").agentId, "grok");
  assert.equal(classifyModelAgent("QWEN3-CODER").agentId, "qwen");
  assert.equal(classifyModelAgent("team-default-large").agentId, "unknown");
});

test("classification maps are bounded to the provider model catalog", () => {
  assert.equal(
    isModelClassificationMap(
      { "gpt-6.2-sol": classifyModelAgent("gpt-6.2-sol") },
      ["gpt-6.2-sol"],
    ),
    true,
  );
  assert.equal(
    isModelClassificationMap(
      { "other-model": classifyModelAgent("gpt-6.2-sol") },
      ["gpt-6.2-sol"],
    ),
    false,
  );
});

test("legacy and classified Provider records remain valid", () => {
  const base = {
    id: "11111111-1111-1111-1111-111111111111",
    name: "Provider A",
    baseUrl: "https://provider.example",
    models: ["gpt-6.2-sol", "claude-4.5-sonnet"],
  };
  assert.equal(isProviderInfo(base), true);
  assert.equal(
    isProviderInfo({
      ...base,
      modelAgents: {
        "gpt-6.2-sol": classifyModelAgent("gpt-6.2-sol"),
        "claude-4.5-sonnet": classifyModelAgent("claude-4.5-sonnet"),
      },
    }),
    true,
  );
});
