import { isCodexStepFailureCode } from "@corax/protocol";
import { CodexStepFailure } from "../codex/native-failure.js";

// A string from an adapter, file or model is not a native terminal receipt.
export function stepFailure(error: unknown, boundCodexTurn: boolean) {
  if (error instanceof CodexStepFailure) {
    return boundCodexTurn && isCodexStepFailureCode(error.code)
      ? error.code
      : "executor_failed";
  }
  return (error as NodeJS.ErrnoException)?.code === "EEXIST"
    ? "target_exists"
    : error instanceof Error &&
        [
          "invalid_input",
          "input_changed",
          "target_exists",
          "invalid_output",
          "workspace_changed",
          "verification_failed",
          "provider_rejected",
          "executor_policy",
          "executor_interrupted",
          "executor_start",
          "executor_empty",
          "executor_failed",
          "executor_tool",
          "stale_review",
          "input_limit",
        ].includes(error.message)
      ? error.message
      : "step_failed";
}
