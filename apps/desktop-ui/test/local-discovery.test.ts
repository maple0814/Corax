import assert from "node:assert/strict";
import test from "node:test";
import { groupsFor } from "../src/features/providers/local-discovery-groups.js";
import type { ProviderDiscovery } from "@corax/protocol";

test("local discovery groups Gemini ACP alongside Codex and Claude models", () => {
  const discovery: ProviderDiscovery = {
    discoveryId: "00000000-0000-4000-8000-000000000001",
    candidates: [
      {
        id: "codex",
        name: "Codex",
        executable: "/usr/bin/codex",
        version: "0.1.0",
        models: ["GPT-6.3", "deepseek-v4"],
      },
      {
        id: "claude-code",
        name: "Claude Code",
        executable: "/usr/bin/claude",
        version: "1.0.0",
        models: ["GPT-6.3", "claude-sonnet-4"],
      },
      {
        id: "gemini",
        name: "Gemini CLI",
        executable: "/usr/bin/gemini",
        version: "0.69.0",
        models: ["gemini-2.5-flash"],
      },
    ],
  };
  const groups = groupsFor(discovery);
  assert.deepEqual(
    groups.map(([agent, models]) => [agent, models.length]),
    [
      ["codex", 1],
      ["claude-code", 1],
      ["deepseek", 1],
      ["gemini", 1],
    ],
  );
  assert.deepEqual(groups[0]?.[1][0], {
    id: "GPT-6.3",
    source: "Codex · Claude Code",
  });
});
