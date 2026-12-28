// Main-turn outcomes are independent of step execution and never trigger retries.
const reasons = [
  "codex_turn_limit",
  "codex_auth_required",
  "codex_turn_connection",
  "codex_turn_stream_open",
  "codex_turn_stream_lost",
  "codex_turn_overloaded",
  "codex_turn_request",
  "codex_turn_internal",
] as const;
export type CodexTurnFailureCode = (typeof reasons)[number];
export function isCodexTurnFailureCode(
  value: unknown,
): value is CodexTurnFailureCode {
  return reasons.some((code) => code === value);
}
