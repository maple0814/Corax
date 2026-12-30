import type { AgentMarkKind } from "./agent-identity.js";

const rules: readonly [AgentMarkKind, RegExp][] = [
  ["codex", /(?:gpt|sol|astra)/u],
  ["claude", /(?:claude|sonnet|opus)/u],
  ["deepseek", /deepseek/u],
  ["kimi", /(?:kimi|moonshot)/u],
  ["glm", /(?:glm|chatglm)/u],
  ["gemini", /(?:gemini|genimi|gemma)/u],
  ["grok", /(?:grok|gork)/u],
  ["qwen", /(?:qwen|qwq|tongyi)/u],
  ["mistral", /(?:mistral|mixtral|codestral)/u],
  ["doubao", /(?:doubao|volcengine)/u],
  ["llama", /llama/u],
  ["minimax", /minimax/u],
];

export function modelBrandForId(model: string): AgentMarkKind {
  const normalized = model.normalize("NFKC").trim().toLowerCase();
  if (!normalized) return "api";
  return rules.find(([, pattern]) => pattern.test(normalized))?.[0] ?? "api";
}
