import assert from "node:assert/strict";
import test from "node:test";
import {
  isModelReasoningCapability,
  isProviderCommand,
  isProviderInfo,
  selectableModel,
  remoteRef,
  type ModelOption,
} from "../src/index.js";

const providerId = "11111111-1111-4111-8111-111111111111";
const base = {
  id: providerId,
  name: "Team API",
  baseUrl: "https://fixture.invalid",
  models: ["reasoning", "plain"],
};

test("reasoning capability accepts a bounded unique per-model effort catalog", () => {
  assert(
    isModelReasoningCapability({
      efforts: ["low", "medium", "high"],
      defaultEffort: "medium",
    }),
  );
  assert(isModelReasoningCapability({ efforts: ["low", "high"] }));
  for (const invalid of [
    { efforts: [] },
    { efforts: ["low", "low"] },
    { efforts: ["low"], defaultEffort: "high" },
    { efforts: ["unsupported"] },
    { efforts: ["low"], extra: true },
  ])
    assert.equal(isModelReasoningCapability(invalid), false);
});

test("provider model effort metadata and configuration commands validate exact models", () => {
  const capability = { efforts: ["low", "high"], defaultEffort: "low" };
  assert(
    isProviderInfo({
      ...base,
      reasoningEfforts: { reasoning: capability },
    }),
  );
  assert.equal(
    isProviderInfo({
      ...base,
      reasoningEfforts: { missing: capability },
    }),
    false,
  );
  const command = {
    type: "provider.manage",
    action: "reasoning-efforts",
    id: providerId,
    model: "reasoning",
    capability,
  };
  assert(isProviderCommand(command));
  assert.equal(isProviderCommand({ ...command, model: "bad model" }), false);
  assert.equal(
    isProviderCommand({
      ...command,
      capability: { efforts: ["high", "high"] },
    }),
    false,
  );
  assert(isProviderCommand({ ...command, capability: null }));
});

test("remote selection may leave a configured reasoning effort unset", () => {
  const id = remoteRef(providerId, "reasoning");
  const model: ModelOption = {
    id,
    name: "Reasoning",
    efforts: ["low", "high"],
    defaultEffort: "high",
    isDefault: false,
  };
  assert(selectableModel([model], { id }));
  assert(selectableModel([model], { id, effort: "low" }));
  assert.equal(selectableModel([model], { id, effort: "ultra" }), false);
  assert.equal(
    selectableModel([model], { id: "native", effort: "low" }),
    false,
  );
});
