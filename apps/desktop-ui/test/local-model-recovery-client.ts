import {
  isCoraxCommandResultEnvelope,
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
  type CoraxEvent,
  type ModelSelection,
} from "@corax/protocol";
import { ids, LocalClient, reply } from "./local-compact-window.js";

export const known = { id: "compact-fixture", effort: "medium" } as const;
const occurredAt = "2026-12-26T00:00:00Z";

type Restart = boolean | "before-confirmation" | "completed-switch";

export function recoveryHistory(
  last: ModelSelection,
  restart: Restart,
  binding = ids,
) {
  const events: CoraxEvent[] = [];
  function emit(
    type: CoraxEvent["type"],
    payload: CoraxEvent["payload"],
    turnId?: string,
  ) {
    const seq = events.length + 1;
    events.push({
      version: 1,
      ...binding,
      eventId: `history-${seq}`,
      seq,
      type,
      occurredAt,
      payload,
      ...(turnId ? { turnId } : {}),
      ...(type === "message.delta" ? { itemId: "partial" } : {}),
    });
  }
  function start(id: string, nativeSelection: ModelSelection) {
    emit("message.created", { messageId: id, role: "user", text: id });
    emit("turn.starting", { status: "starting" });
    emit(
      "turn.started",
      {
        status: "running",
        source: "native",
        main: "codex",
        messageId: id,
        nativeThread: `carrier-${id}`,
        nativeSelection,
      },
      `turn-${id}`,
    );
  }
  const first = restart ? known : last;
  start("first", first);
  emit(
    "turn.completed",
    { status: "completed", main: "codex", nativeSelection: first },
    "turn-first",
  );
  if (restart) {
    if (restart === "before-confirmation") {
      emit("message.created", {
        messageId: "lost",
        role: "user",
        text: "unconfirmed local question",
      });
      emit("turn.starting", { status: "starting" });
    } else {
      start("second", last);
      if (restart === "completed-switch") {
        emit(
          "turn.completed",
          { status: "completed", main: "codex", nativeSelection: last },
          "turn-second",
        );
      } else {
        emit("message.delta", { delta: "unfinished" }, "turn-second");
      }
    }
    emit("session.status", { status: "interrupted", reason: "runner_restart" });
  }
  return events;
}

// Exercise the real cold selection, restoreSession and SessionStream. Split
// the restart from the accepted turn so it must survive a page boundary.
export class RecoveryClient extends LocalClient {
  private readonly records: CoraxEvent[];
  readonly reads: string[] = [];
  constructor(
    last: ModelSelection,
    private readonly restart: Restart,
  ) {
    super();
    this.records = recoveryHistory(last, restart);
    this.currentSelection = undefined;
  }
  override async command(
    cmd: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    const status = this.restart ? "interrupted" : "idle";
    if (cmd.type === "session.list") {
      if (cmd.page?.limit !== 5 || cmd.page.before)
        throw new Error("recovery_first_page");
      return {
        ...reply,
        sessions: [
          {
            id: ids.sessionId,
            threadId: ids.threadId,
            workspace: this.workspace,
            status,
            createdAt: occurredAt,
            updatedAt: occurredAt,
          },
        ],
      };
    }
    if (cmd.type === "session.transcript")
      return {
        ...reply,
        ...ids,
        transcript: {
          messages: [],
          throughSeq: 0,
          complete: true,
        },
      };
    if (cmd.type !== "session.open" && cmd.type !== "session.replay")
      return super.command(cmd);
    if (cmd.sessionId !== ids.sessionId || cmd.historySource !== "corax")
      throw new Error("recovery_history_scope");
    if (cmd.type === "session.open") {
      this.reads.push("open");
      return {
        ...reply,
        ...ids,
        status,
        continuation: "local",
        readOnly: false,
      };
    }
    this.reads.push(`replay:${cmd.lastSeq}`);
    const events = this.records.slice(
      cmd.lastSeq,
      this.restart && !cmd.lastSeq ? -1 : undefined,
    );
    const nextSeq = events.at(-1)?.seq;
    const page = {
      ...reply,
      ...ids,
      events,
      nextSeq,
      replayComplete: nextSeq === this.records.length,
    };
    if (!isCoraxCommandResultEnvelope(page))
      throw new Error("recovery_invalid_page");
    return page;
  }
}
