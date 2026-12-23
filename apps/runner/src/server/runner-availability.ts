import type { CoraxCommand } from "../protocol/envelope.js";

export type RunnerState = "ready" | "draining" | "codex_exited";
export type RunnerStateReader = (
  purpose?: "command" | "turn_result",
) => RunnerState;

type UnavailableResult = {
  ok: false;
  error: { code: "runner_draining" | "codex_process_exited"; message: string };
};

export function commandUnavailable(
  state: RunnerState,
  command: CoraxCommand["type"],
): UnavailableResult | undefined {
  if (state === "ready") return;
  if (state === "draining")
    return {
      ok: false,
      error: { code: "runner_draining", message: "Corax is shutting down" },
    };
  switch (command) {
    case "session.close":
    case "session.status":
    case "session.list":
    case "session.open":
    case "session.replay":
    case "extension.manage":
    case "workspace.status":
      return;
    default:
      return {
        ok: false,
        error: { code: "codex_process_exited", message: "Codex exited" },
      };
  }
}
