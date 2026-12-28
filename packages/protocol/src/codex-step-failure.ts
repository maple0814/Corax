// Closed vocabulary for an already bound execution turn, not a retry policy.
const failures = [
  "executor_codex_limit",
  "executor_codex_auth",
  "executor_codex_connection",
  "executor_codex_stream_open",
  "executor_codex_stream_lost",
  "executor_codex_overloaded",
  "executor_codex_request",
  "executor_codex_internal",
] as const;

export type CodexStepFailureCode = (typeof failures)[number];
export function isCodexStepFailureCode(
  value: unknown,
): value is CodexStepFailureCode {
  return failures.some((code) => code === value);
}
