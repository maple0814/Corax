import type { CoraxCommand, CoraxCommandResult } from "@corax/protocol";
import { findSession } from "../persistence/find-session.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { Session } from "./session-state.js";

type LocalClose = Extract<
  CoraxCommand,
  { type: "session.close"; historySource: "corax" }
>;

function refused(
  code:
    | "session_not_found"
    | "session_scope_mismatch"
    | "turn_active"
    | "turn_state_unknown"
    | "run_active",
) {
  return {
    ok: false,
    error: { code, message: "Cannot close local conversation" },
  };
}

// Called under the session queue. A live owner still needs the normal release path.
export function checkLocalClose(
  { sessionId, threadId }: LocalClose,
  workspace: string,
  store: PersistenceStore | undefined,
  active: Session | undefined,
  runActive: boolean,
): CoraxCommandResult | undefined {
  const saved = findSession(store, workspace, sessionId);
  if (!saved) return refused("session_not_found");
  if (
    saved.id !== sessionId ||
    saved.threadId !== threadId ||
    (active && (active.id !== sessionId || active.threadId !== threadId))
  )
    return refused("session_scope_mismatch");
  if (runActive) return refused("run_active");
  if (active?.localPreparing || active?.localUncertain)
    return refused("turn_state_unknown");
  for (const status of active
    ? [saved.status, active.status]
    : [saved.status]) {
    if (status === "running" || status === "interrupt_requested")
      return refused("turn_active");
    if (!["idle", "interrupted", "failed", "closed"].includes(status))
      return refused("turn_state_unknown");
  }
  if (!active) return { ok: true, sessionId, threadId };
}
