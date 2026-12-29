import type {
  CoraxCommand,
  CoraxCommandResultEnvelope,
  CoraxEvent,
  SessionSummary,
} from "@corax/protocol";
import { CoraxRunnerClient } from "../src/runner/client.js";

const reply = {
  version: 1,
  kind: "result",
  ok: true,
  requestId: "local-fixture",
} as const;
export class HistoryClient extends CoraxRunnerClient {
  count = 0;
  project = "/fixture/workspace-a";
  epoch = 0;
  promoteTarget = false;
  failedTarget = false;
  failNext = false;
  holdLookup = false;
  lookupReturned = false;
  releaseLookup?: () => void;
  failLookup = false;
  titlesSupported = true;
  hold = false;
  release?: () => void;
  requests: CoraxCommand[] = [];
  events: CoraxEvent[] = [];
  private readonly titles = new Map<string, string>();
  private testEventListener?: Parameters<CoraxRunnerClient["onEvent"]>[0];
  override get workspace() {
    return this.project;
  }
  override connectionGuard() {
    const epoch = this.epoch;
    return () => epoch === this.epoch;
  }
  override onEvent(listener: Parameters<CoraxRunnerClient["onEvent"]>[0]) {
    this.testEventListener = listener;
  }
  emitLive(event: CoraxEvent) {
    this.events.push(event);
    this.testEventListener?.(event, false, false);
  }
  override async restoreSession() {
    /* Replay transport is covered by Runner tests. */
  }
  override async command(
    command: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    this.requests.push(command);
    const summary = (id: string, includeTitle = false): SessionSummary => ({
      id,
      threadId: `thread-${id}`,
      workspace: this.workspace,
      ...(includeTitle && this.titles.has(id)
        ? { title: this.titles.get(id) }
        : {}),
      status: this.failedTarget && id === "local-000" ? "failed" : "idle",
      createdAt: "2026-12-25T00:00:00.000Z",
      updatedAt:
        this.promoteTarget && id === "local-000"
          ? "2026-12-25T00:00:01.000Z"
          : "2026-12-25T00:00:00.000Z",
    });
    if (command.type === "session.search") {
      const workspace = this.workspace;
      if (this.holdLookup) {
        await new Promise<void>((resolve) => {
          this.releaseLookup = resolve;
        });
        this.lookupReturned = true;
      }
      if (this.failLookup) {
        this.failLookup = false;
        return {
          ...reply,
          ok: false,
          error: { code: "history_unavailable", message: "fixture" },
        };
      }
      const hit = {
        id: "local-000",
        threadId: "thread-local-000",
        seq: 4,
        occurredAt: "2026-12-25T00:00:00.000Z",
        excerpt: "支付回调 · payment reminder",
      };
      if (command.query === "page" && !command.before)
        return {
          ...reply,
          messageSearch: { workspace, hits: [], nextBefore: 7 },
        };
      if (command.query === "page" && command.before !== 7)
        throw Error("wrong_cursor");
      return {
        ...reply,
        messageSearch: {
          workspace,
          hits: command.query === "empty" ? [] : [hit],
        },
      };
    }
    if (
      command.type === "session.open" &&
      command.includeTitle &&
      !this.titlesSupported
    )
      return {
        ...reply,
        ok: false,
        error: { code: "invalid_command_envelope", message: "fixture" },
      };
    if (command.type === "session.transcript")
      return {
        ...reply,
        sessionId: command.sessionId,
        threadId: command.threadId,
        transcript: { messages: [], throughSeq: 0, complete: true },
      };
    if (command.type === "session.open")
      return {
        ...reply,
        sessionId: command.sessionId,
        threadId: `thread-${command.sessionId}`,
        ...(command.historySource === "corax"
          ? { openedSession: summary(command.sessionId, command.includeTitle) }
          : {}),
        status: "idle",
        readOnly: false,
        continuation: "local",
      };
    if (command.type === "session.rename") {
      if (!this.titlesSupported)
        return {
          ...reply,
          ok: false,
          error: { code: "invalid_command_envelope", message: "fixture" },
        };
      this.titles.set(command.sessionId, command.title);
      return {
        ...reply,
        sessionId: command.sessionId,
        sessionTitle: command.title,
      };
    }
    if (command.type !== "session.list" || !command.page)
      throw new Error("unexpected_history_command");
    if (command.includeTitles && !this.titlesSupported)
      return {
        ...reply,
        ok: false,
        error: { code: "invalid_command_envelope", message: "fixture" },
      };
    if (command.page.before && this.failNext) {
      this.failNext = false;
      return {
        ...reply,
        ok: false,
        error: { code: "persistence_unavailable", message: "fixture" },
      };
    }
    const rows: SessionSummary[] = Array.from(
      { length: this.count },
      (_, index) =>
        summary(
          `local-${String(this.count - index - 1).padStart(3, "0")}`,
          command.includeTitles,
        ),
    );
    if (this.promoteTarget) {
      const target = rows.findIndex((row) => row.id === "local-000");
      if (target > 0) rows.unshift(...rows.splice(target, 1));
    }
    const start = command.page.before
      ? rows.findIndex((row) => row.id === command.page!.before!.id) + 1
      : 0;
    const sessions = rows.slice(start, start + command.page.limit);
    const last = sessions.at(-1);
    const result = {
      ...reply,
      sessions,
      ...(last && start + sessions.length < rows.length
        ? { nextSessionCursor: { id: last.id, updatedAt: last.updatedAt } }
        : {}),
    };
    if (command.page.before && this.hold)
      await new Promise<void>((resolve) => {
        this.release = resolve;
      });
    return result;
  }
}
