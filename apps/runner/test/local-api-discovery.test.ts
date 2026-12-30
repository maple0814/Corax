import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discoverLocalApiModels } from "../src/providers/local-api-discovery.js";

test("local API discovery reads Codex and Claude credentials transiently and returns only model metadata", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "corax-local-api-discovery-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, ".codex"));
  mkdirSync(join(root, ".claude"));
  writeFileSync(
    join(root, ".codex", "config.toml"),
    `[model_providers.custom]\nbase_url = "http://127.0.0.1:3425/v1"\nexperimental_bearer_token = "unit-codex-value"\n`,
  );
  writeFileSync(
    join(root, ".claude", "settings.json"),
    JSON.stringify({
      env: {
        ANTHROPIC_BASE_URL: "http://127.0.0.1:3425",
        ANTHROPIC_AUTH_TOKEN: "unit-claude-value",
      },
    }),
  );
  const seen: { url: string; authorization?: string; apiKey?: string }[] = [];
  const request: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    seen.push({
      url: String(input),
      authorization: headers.get("authorization") ?? undefined,
      apiKey: headers.get("x-api-key") ?? undefined,
    });
    return new Response(
      JSON.stringify({ data: [{ id: "GPT-6.3" }, { id: "deepseek-v4" }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  const result = await discoverLocalApiModels(root, root, request);
  assert.deepEqual(
    result.map((candidate) => candidate.id),
    ["codex", "claude-code"],
  );
  assert.deepEqual(result[0]?.models, ["GPT-6.3", "deepseek-v4"]);
  assert.equal(result[0]?.modelAgents?.["GPT-6.3"].agentId, "codex");
  assert.equal(result[0]?.modelAgents?.["deepseek-v4"].agentId, "deepseek");
  assert.equal(seen.length, 2);
  assert.equal(
    seen.every((item) => item.authorization?.startsWith("Bearer ")),
    true,
  );
  assert.equal(
    seen.some((item) => item.apiKey === "unit-claude-value"),
    true,
  );
});
