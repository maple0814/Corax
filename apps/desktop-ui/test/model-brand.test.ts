import assert from "node:assert/strict";
import test from "node:test";
import { modelBrandForId } from "../src/features/providers/model-brand.js";

test("maps high-confidence model families to vendor marks", () => {
  assert.equal(modelBrandForId("gpt-5.2"), "codex");
  assert.equal(modelBrandForId("anthropic/claude-sonnet-4"), "claude");
  assert.equal(modelBrandForId("deepseek-chat"), "deepseek");
  assert.equal(modelBrandForId("glm-4.5"), "glm");
  assert.equal(modelBrandForId("qwen3-coder"), "qwen");
  assert.equal(modelBrandForId("google/gemini-2.5-pro"), "gemini");
  assert.equal(modelBrandForId("mixtral-8x7b"), "mistral");
  assert.equal(modelBrandForId("grok-4"), "grok");
  assert.equal(modelBrandForId("GORK-4"), "grok");
  assert.equal(modelBrandForId("moonshot-v1-8k"), "kimi");
  assert.equal(modelBrandForId("doubao-pro-32k"), "doubao");
  assert.equal(modelBrandForId("meta/llama-4"), "llama");
  assert.equal(modelBrandForId("MiniMax-M2"), "minimax");
});

test("matches the configured keywords case-insensitively", () => {
  assert.equal(modelBrandForId("mini-pro"), "api");
  assert.equal(modelBrandForId("my-gpt-like-model"), "codex");
  assert.equal(modelBrandForId("GENIMI-3.8"), "gemini");
  assert.equal(modelBrandForId("ark-model"), "api");
  assert.equal(modelBrandForId("glmish"), "glm");
});
