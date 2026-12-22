import type { CoraxCommand } from "@corax/protocol";
import type { CodexAppServerPort } from "../codex/app-server.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { Session } from "./session-state.js";

function error(code: string) {
  return {
    ok: false,
    error: { code, message: "Corax session history unavailable" },
  };
}

type HistoryCommand = Extract<
  CoraxCommand,
  { type: "session.list" | "session.open" | "session.replay" }
>;

export class HistoryService {
  constructor(
    private readonly workspace: string,
    private readonly sessions: ReadonlyMap<string, Session>,
    private readonly codex: CodexAppServerPort,
    private readonly store?: PersistenceStore,
  ) {}

  async execute(command: HistoryCommand): Promise<Record<string, unknown>> {
    const history = this.store?.listSessions(this.workspace) ?? [];
    if (command.type === "session.list") return { ok: true, sessions: history };
    const active = this.sessions.get(command.sessionId);
    const summary = history.find((session) => session.id === command.sessionId);
    if (
      !summary ||
      !this.store ||
      (active && active.threadId !== summary.threadId)
    )
      return error("session_not_found");
    if (!active) {
      try {
        if (
          !(await this.codex.matchesThreadWorkspace(
            summary.threadId,
            summary.workspace,
          ))
        )
          return error("session_scope_mismatch");
      } catch {
        return error("session_scope_unverified");
      }
    }
    if (command.type === "session.open") {
      return {
        ok: true,
        sessionId: summary.id,
        threadId: summary.threadId,
        status: active?.status ?? summary.status,
        readOnly: !active,
      };
    }
    try {
      const { events, hasMore } = this.store.listEvents(
        summary.id,
        command.lastSeq,
      );
      if (events.some((event) => event.threadId !== summary.threadId))
        return error("session_scope_mismatch");
      return {
        ok: true,
        sessionId: summary.id,
        events,
        replayComplete: !hasMore,
        nextSeq: events.at(-1)?.seq ?? command.lastSeq,
      };
    } catch {
      return error("event_replay_incomplete");
    }
  }
}
