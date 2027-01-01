import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { discoverClaudeCode } from "../src/providers/claude-discovery.js";

test("Claude discovery reads only public model fields and classifies the catalog", (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-claude-discovery-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, ".claude"));
  writeFileSync(
    join(root, ".claude", "settings.json"),
    JSON.stringify({
      model: "claude-sonnet-4-5",
      modelPicker: {
        options: [
          { model: "gpt-6.3-astra", label: "GPT" },
          { model: "deepseek/deepseek-v4-flash[1m]", label: "DeepSeek" },
        ],
      },
      modelSettings: { "claude-opus-4-5": { autoCompactWindow: 200000 } },
      env: {
        ANTHROPIC_AUTH_TOKEN: "must-not-be-read",
        ANTHROPIC_DEFAULT_SONNET_MODEL: "claude-sonnet-4-5",
      },
      hooks: { SessionStart: [{ command: "must-not-be-read" }] },
    }),
  );
  const result = discoverClaudeCode(root, root);
  assert.equal(result.id, "claude-code");
  assert.deepEqual(result.models, [
    "claude-opus-4-5",
    "claude-sonnet-4-5",
    "deepseek/deepseek-v4-flash[1m]",
    "gpt-6.3-astra",
  ]);
  assert.equal(
    result.modelAgents?.["claude-sonnet-4-5"].agentId,
    "claude-code",
  );
  assert.equal(result.modelAgents?.["gpt-6.3-astra"].agentId, "codex");
  assert.equal(
    result.modelAgents?.["deepseek/deepseek-v4-flash[1m]"].agentId,
    "deepseek",
  );
  assert.match(basename(result.executable), /^claude(?:\.exe)?$/u);
});
