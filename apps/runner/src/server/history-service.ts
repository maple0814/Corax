import { readMarks } from "../persistence/session-marks.js";
import { pinLimit } from "@corax/protocol";
import type { AgentBinding, CoraxCommand } from "@corax/protocol";
import type { CodexAppServerPort } from "../codex/app-server.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { Session } from "./session-state.js";
import { continuation } from "./continuity.js";
import { findSession } from "../persistence/find-session.js";

function error(code: string) {
  return {
    ok: false,
    error: { code, message: "Corax session history unavailable" },
  };
}

type HistoryCommand = Extract<
  CoraxCommand,
  {
    type:
      | "session.search"
      | "session.list"
      | "session.open"
      | "session.replay"
      | "session.transcript"
      | "session.rename";
  }
>;

function recordedStorage(id: string, binding?: AgentBinding, active?: Session) {
  if (!binding || binding.conversationId !== id) return;
  if (
    active &&
    (active.id !== id ||
      active.nativeId !== binding.nativeId ||
      active.providerInstance !== binding.instanceId ||
      active.persistent === undefined ||
      binding.persistence === "legacy" ||
      active.persistent !== (binding.persistence === "persistent"))
  )
    return;
  return binding.persistence;
}

export class HistoryService {
  constructor(
    private readonly workspace: string,
    private readonly sessions: ReadonlyMap<string, Session>,
    private readonly codex: CodexAppServerPort,
    private readonly store?: PersistenceStore,
  ) {}

  async execute(command: HistoryCommand): Promise<Record<string, unknown>> {
    if (command.type === "session.search") {
      try {
        const messageSearch = this.store?.searchMessages?.(
          this.workspace,
          command,
        );
        return messageSearch
          ? { ok: true, messageSearch }
          : error("history_unavailable");
      } catch {
        return error("history_unavailable");
      }
    }
    if (command.type === "session.list") {
      try {
        const history =
          this.store?.listSessions(
            this.workspace,
            command.page,
            command.shelf,
            command.includeRuns,
          ) ?? [];
        const pinnedSessions =
          command.shelf === "recent" &&
          !command.page?.before &&
          this.store?.desk
            ? this.store.listSessions(
                this.workspace,
                { limit: pinLimit },
                "pinned",
                command.includeRuns,
              )
            : undefined;
        const page = command.page
          ? history.slice(0, command.page.limit)
          : history;
        const sessions = command.includeTitles
          ? page
          : page.map((summary) => {
              const withoutTitle = { ...summary };
              delete withoutTitle.title;
              return withoutTitle;
            });
        const last = sessions.at(-1);
        return {
          ok: true,
          sessions,
          ...(pinnedSessions ? { pinnedSessions } : {}),
          ...(command.page && last && history.length > sessions.length
            ? { nextSessionCursor: { updatedAt: last.updatedAt, id: last.id } }
            : {}),
        };
      } catch {
        return error("history_unavailable");
      }
    }
    if (command.type === "session.rename") {
      const summary = findSession(
        this.store,
        this.workspace,
        command.sessionId,
      );
      const active = this.sessions.get(command.sessionId);
      if (
        !summary ||
        (active && active.threadId !== summary.threadId) ||
        !this.store?.renameSession
      )
        return error("session_not_found");
      try {
        if (
          !this.store.renameSession(
            this.workspace,
            summary.id,
            summary.threadId,
            command.title,
          )
        )
          return error("session_not_found");
        return {
          ok: true,
          sessionId: summary.id,
          sessionTitle: command.title,
        };
      } catch {
        return error("history_unavailable");
      }
    }
    const active = this.sessions.get(command.sessionId);
    const summary = findSession(this.store, this.workspace, command.sessionId);
    if (
      !summary ||
      !this.store ||
      (active && active.threadId !== summary.threadId)
    )
      return error("session_not_found");
    const binding = this.store.bindings?.latest(summary.id);
    if (command.type === "session.transcript") {
      if (command.threadId !== summary.threadId)
        return error("session_scope_mismatch");
      try {
        const transcript = this.store.transcriptPage?.(
          this.workspace,
          summary.id,
          summary.threadId,
          command.beforeSeq,
        );
        return transcript
          ? {
              ok: true,
              sessionId: summary.id,
              threadId: summary.threadId,
              transcript,
            }
          : error("history_unavailable");
      } catch (cause) {
        return error(
          cause instanceof Error &&
            cause.message === "transcript_scope_mismatch"
            ? "session_scope_mismatch"
            : "history_unavailable",
        );
      }
    }
    if (command.type === "session.open" && command.historySource === "corax") {
      const status = active?.status ?? summary.status;
      let marks;
      try {
        marks =
          this.store.desk &&
          readMarks(
            this.store.desk.get(summary.id, "organization"),
            summary.threadId,
          );
        if (marks?.archived) return error("session_not_found");
      } catch {
        return error("history_unavailable");
      }
      const summaryWithoutTitle = { ...summary };
      delete summaryWithoutTitle.title;
      return {
        ok: true,
        sessionId: summary.id,
        threadId: summary.threadId,
        status,
        openedSession: {
          ...(command.includeTitle ? summary : summaryWithoutTitle),
          ...(command.includeTitle && marks ? { marks } : {}),
          status,
        },
        continuation: "local",
        readOnly: false,
      };
    }
    if (
      command.historySource !== "corax" &&
      !active &&
      (!binding || binding.persistence === "temporary")
    ) {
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
      const current = this.sessions.get(summary.id);
      const latest = this.store.bindings?.latest(summary.id);
      const pending =
        !current && latest && this.store.bindings?.hasRebuildIntent(latest);
      const mode =
        current && !current.detachedBinding
          ? "live"
          : pending
            ? "replay"
            : continuation(this.codex, latest);
      const storage = !pending && recordedStorage(summary.id, latest, current);
      return {
        ok: true,
        sessionId: summary.id,
        threadId: summary.threadId,
        status: current?.status ?? summary.status,
        ...(pending ? { rebuildPending: true } : {}),
        ...(storage ? { nativePersistence: storage } : {}),
        continuation: mode,
        readOnly: mode === "replay" || mode === "rebuild",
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
