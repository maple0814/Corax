import type { AgentMarkKind } from "./agent-identity.js";

const rules: readonly [AgentMarkKind, RegExp][] = [
  ["codex", /^(?:[^/]+\/)?codex(?:[-_.:/]|$)/u],
  ["claude", /^(?:[^/]+\/)?claude(?:[-_.:/]|$)/u],
  ["deepseek", /^(?:[^/]+\/)?deepseek(?:[-_.:/]|$)/u],
  ["glm", /^(?:[^/]+\/)?(?:glm|chatglm)(?:[-_.:/]|$)/u],
  ["openai", /^(?:openai\/)?(?:gpt|chatgpt|o[134])(?:[-_.:/]|$)/u],
  ["qwen", /^(?:qwen\d*|qwq|tongyi)(?:[-_.:/]|$)/u],
  ["gemini", /^(?:google\/)?(?:gemini|gemma)(?:[-_.:/]|$)/u],
  ["mistral", /^(?:mistral|mixtral|codestral)(?:[-_.:/]|$)/u],
  ["grok", /^(?:grok)(?:[-_.:/]|$)/u],
  ["kimi", /^(?:kimi|moonshot)(?:[-_.:/]|$)/u],
  ["doubao", /^(?:doubao|volcengine)(?:[-_.:/]|$)/u],
  ["llama", /^(?:meta\/)?llama(?:[-_.:/]|$)/u],
  ["minimax", /^(?:minimax)(?:[-_.:/]|$)/u],
];

export function modelBrandForId(model: string): AgentMarkKind {
  const normalized = model.normalize("NFKC").trim().toLowerCase();
  if (!normalized) return "api";
  return rules.find(([, pattern]) => pattern.test(normalized))?.[0] ?? "api";
}
