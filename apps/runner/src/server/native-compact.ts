import { supports, record, type CoraxCommand } from "@corax/protocol";
import type {
  CodexAppServerPort,
  CodexNotification,
} from "../codex/app-server.js";
import { isNativeId } from "../codex/native-history.js";
import { codexProfile } from "../codex/profile.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import { nativeSelection } from "./resume-binding.js";
import { decodeUsage } from "./agent-observer.js";
import { usageFrame } from "./compact-start.js";
import type { Session } from "./session-state.js";

export function compactSelection(
  codex: CodexAppServerPort,
  session: Session,
  bindings?: PersistenceStore["bindings"],
) {
  if (
    !bindings ||
    !supports(codexProfile(codex), "compact") ||
    session.status !== "idle" ||
    session.activeTurnId ||
    session.rebuildSummary ||
    !session.compactAfter ||
    session.compactAfter !== session.lastTerminalTurnId ||
    bindings.lastMain(session.id) !== "codex" ||
    (session.persistent &&
      bindings.latest(session.id)?.head !== session.compactAfter)
  )
    return;
  return nativeSelection(codex, session, bindings);
}

export function compactRequest(
  command: Extract<CoraxCommand, { type: "turn.send" }>,
) {
  return (
    command.text.trim() === "/compact" &&
    !!command.messageId &&
    (!command.main || command.main === "codex") &&
    !command.executor &&
    !command.selection &&
    !command.handoff
  );
}

// A completed turn alone is not a compaction receipt. Require both halves
// of the canonical item on the active turn before publishing its boundary.
export function compactNotification(
  session: Session,
  { method, params: p }: CodexNotification,
  observe: (n: CodexNotification) => void,
) {
  const state = session.compaction;
  if (!state) return true;
  const threadId = session.nativeId ?? session.threadId,
    turnId = session.activeTurnId;
  if (!turnId || p.threadId !== threadId) return false;
  if (method === "turn/completed") {
    if (!record(p.turn) || p.turn.id !== turnId) return false;
    if (
      p.turn.status === "completed" &&
      state.confirmed &&
      state.item &&
      !state.invalid
    ) {
      observe({
        method: "item/completed",
        params: {
          threadId,
          turnId,
          item: { type: "contextCompaction", id: state.item },
        },
      });
      const fresh = state.fresh;
      if (fresh) observe(usageFrame(threadId, turnId, fresh));
    }
    return true;
  }
  if (p.turnId !== turnId) return false;
  if (method === "thread/tokenUsage/updated") {
    if (!state.confirmed) return true;
    const fresh = decodeUsage(p.tokenUsage);
    if (fresh && (!state.fresh || fresh.total > state.fresh.total))
      state.fresh = fresh;
    return false;
  }
  if (method !== "item/started" && method !== "item/completed") {
    if (method.startsWith("item/")) state.invalid = true;
    return false;
  }
  if (
    !record(p.item) ||
    p.item.type !== "contextCompaction" ||
    !isNativeId(p.item.id) ||
    (state.item && state.item !== p.item.id)
  ) {
    state.invalid = true;
    return false;
  }
  if (state.invalid || state.confirmed) return false;
  if (method === "item/started") {
    if (state.item) return false;
    state.item = p.item.id;
    return false;
  }
  if (!state.item) {
    state.invalid = true;
    return false;
  }
  state.confirmed = true;
  return false;
}
