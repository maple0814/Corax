import {
  isCoraxCommandResultEnvelope,
  type CoraxCommand,
  type CoraxCommandResultEnvelope,
  type CoraxEvent,
} from "@corax/protocol";
import { LocalClient, reply } from "./local-compact-window.js";
import { HistoryClient } from "./local-history-client.js";
import { known, recoveryHistory } from "./local-model-recovery-client.js";

export const oldest = "local-000";
export const latest = "local-144";
export const retired = { id: "retired-model", effort: "high" } as const;
const scope = (sessionId: string) => ({
  sessionId,
  threadId: "thread-" + sessionId,
});

export class OldestClient extends LocalClient {
  readonly pages = new HistoryClient();
  readonly opened: string[] = [];
  readonly cursors: number[] = [];
  private readonly records = recoveryHistory(retired, true, scope(oldest));
  private readonly recent = recoveryHistory(known, false, scope(latest));
  private deliver?: Parameters<LocalClient["onEvent"]>[0];
  constructor() {
    super();
    this.currentSelection = undefined;
    this.pages.count = 145;
    this.pages.project = this.workspace;
  }
  override onEvent(listener: Parameters<LocalClient["onEvent"]>[0]) {
    super.onEvent(listener);
    this.deliver = listener;
  }
  override async command(
    cmd: CoraxCommand,
  ): Promise<CoraxCommandResultEnvelope> {
    if (cmd.type === "session.transcript") return this.pages.command(cmd);
    if (cmd.type === "session.list") {
      const page = await this.pages.command(cmd);
      return {
        ...page,
        sessions: page.sessions?.map((row) =>
          row.id === oldest && !this.pages.promoteTarget
            ? { ...row, status: "interrupted" }
            : row,
        ),
      };
    }
    if (cmd.type === "session.status")
      return { ...reply, ...scope(cmd.sessionId) };
    if (
      cmd.type !== "session.open" &&
      cmd.type !== "session.replay" &&
      cmd.type !== "turn.send"
    )
      return super.command(cmd);
    if (
      cmd.historySource !== "corax" ||
      (cmd.sessionId !== oldest && cmd.sessionId !== latest)
    )
      throw Error("oldest_scope");
    const binding = scope(cmd.sessionId);
    const old = cmd.sessionId === oldest;
    if (cmd.type === "session.open") {
      this.opened.push(cmd.sessionId);
      return {
        ...reply,
        ...binding,
        continuation: "local",
        status: old && !this.pages.promoteTarget ? "interrupted" : "idle",
        readOnly: false,
      };
    }
    const records = old ? this.records : this.recent;
    if (cmd.type === "session.replay") {
      if (old) this.cursors.push(cmd.lastSeq);
      const events = records.slice(
        cmd.lastSeq,
        old && !cmd.lastSeq ? 8 : undefined,
      );
      const nextSeq = events.at(-1)?.seq;
      const page = {
        ...reply,
        ...binding,
        events,
        nextSeq,
        replayComplete: nextSeq === records.length,
      };
      if (!isCoraxCommandResultEnvelope(page)) throw Error("oldest_page");
      return page;
    }
    this.sends.push(cmd);
    if (
      !old ||
      this.sends.length !== 1 ||
      cmd.selection?.id !== known.id ||
      cmd.selection.effort !== known.effort ||
      cmd.main !== "codex" ||
      cmd.handoff
    )
      throw Error("oldest_recipient");
    this.pages.promoteTarget = true;
    const turnId = "new-turn";
    const emit = (
      type: CoraxEvent["type"],
      payload: CoraxEvent["payload"],
      bound = true,
    ) => {
      const seq = records.length + 1;
      const event: CoraxEvent = {
        version: 1,
        ...binding,
        seq,
        eventId: "new-" + seq,
        occurredAt: "2026-12-27T00:00:00Z",
        type,
        payload,
        ...(bound ? { turnId } : {}),
        ...(type === "message.delta" ? { itemId: "answer" } : {}),
      };
      records.push(event);
      this.deliver?.(event, false, true);
    };
    const receipt = { main: "codex", nativeSelection: cmd.selection };
    emit(
      "message.created",
      { role: "user", messageId: cmd.messageId, text: cmd.text },
      false,
    );
    emit("turn.starting", { status: "starting" }, false);
    emit("turn.started", {
      ...receipt,
      messageId: cmd.messageId,
      source: "native",
      nativeThread: "carrier-new",
      status: "running",
    });
    emit("message.delta", { delta: "continued" });
    emit("turn.completed", { ...receipt, status: "completed" });
    return { ...reply, ...binding, turnId };
  }
}
