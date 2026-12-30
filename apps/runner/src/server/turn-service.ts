import { writablePermission } from "../codex/turn-permission.js";
import { randomUUID } from "node:crypto";
import { NativeChatStarts } from "./turn-start.js";
import { NativePlanOutput } from "./native-plan-output.js";
import { ProviderFailure } from "../providers/compatible.js";
import type { CompletionResult } from "../providers/compatible.js";
import type { AssembledContext } from "../context/assembler.js";
import { decodeActivity, isToolNotification } from "../codex/activity.js";
import { PublicReceipt } from "../codex/public-receipt.js";
import { safePublicTurn } from "../codex/public-turn.js";
import { TurnActivity } from "../domain/activity/turn-activity.js";
import {
  extractRecord,
  extractString,
  type CodexAppServerPort,
  type CodexNotification,
} from "../codex/app-server.js";
import { chatFailureCode } from "../codex/turn-failure.js";
import {
  normalizeSessionTitle,
  type ModelSelection,
} from "../protocol/envelope.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import { redactSensitiveText } from "../security/redaction.js";
import { StreamRedaction } from "../security/stream-redaction.js";
import type { RunnerStateReader } from "./runner-availability.js";
import type { Session, SessionEventSink } from "./session-state.js";
import type { RemoteTurn } from "./remote-turn.js";

function resultError(
  code: string,
  message: string,
): { ok: false; error: { code: string; message: string } } {
  return { ok: false, error: { code, message } };
}

function commandMessage(error: unknown): string {
  return redactSensitiveText(
    error instanceof Error ? error.message : "Corax command failed",
    2_000,
  );
}

export class TurnService {
  private readonly starts: NativeChatStarts;
  private readonly remote = new WeakMap<Session, AbortController>();
  private readonly streams = new WeakMap<Session, StreamRedaction>();
  private readonly publicProgressItems = new WeakMap<Session, Set<string>>();
  private readonly plans = new WeakMap<Session, NativePlanOutput>();
  private readonly publicReceipts = new WeakMap<Session, PublicReceipt>();
  private readonly activity = new WeakMap<Session, TurnActivity>();

  supervised(session: Session, id: string) {
    if (
      session.activeTurnId !== id ||
      session.turnAgent?.runtime !== "claude" ||
      session.status !== "running"
    )
      throw new ProviderFailure("binding_changed");
    session.turnAgent.chatPermission = "approval-required";
    this.emit(
      "session.status",
      session,
      { status: "running", reason: "claude_supervised" },
      { turnId: id },
    );
  }
  isRemote(session: Session): boolean {
    return this.remote.has(session);
  }

  release(session: Session): void {
    this.starts.release(session);
    session.compaction = undefined;
    this.remote.get(session)?.abort();
    this.remote.delete(session);
    this.streams.delete(session);
    this.publicProgressItems.delete(session);
    this.plans.delete(session);
    this.publicReceipts.delete(session);
    this.activity.delete(session);
  }
  constructor(
    private readonly codex: CodexAppServerPort,
    private readonly emit: SessionEventSink,
    state: RunnerStateReader,
    hasTurn: (id: string, session: Session) => boolean = () => false,
    forward?: (notification: CodexNotification) => void,
    private readonly onConfirmedStart?: (
      session: Session,
      turnId: string,
    ) => void,
    private readonly store?: PersistenceStore,
  ) {
    this.starts = new NativeChatStarts(codex, emit, state, hasTurn, forward);
  }
  bufferCompact(session: Session, notification: CodexNotification) {
    return this.starts.bufferCompact(session, notification);
  }

  private confirmStarted(
    session: Session,
    turnId: string,
    retryOf?: string,
  ): void {
    this.emit(
      "turn.started",
      session,
      {
        status: "running",
        ...(retryOf ? { retryOf } : {}),
        ...(session.pendingMessageId
          ? { messageId: session.pendingMessageId }
          : {}),
        nativeThread: this.remote.has(session)
          ? undefined
          : (session.nativeId ?? session.threadId),
        source: this.remote.has(session) ? "api" : "native",
        ...session.turnAgent,
      },
      { turnId },
    );
    if (this.remote.has(session)) {
      if (session.historySource === "corax") session.localNeedsCarrier = true;
    } else if (session.turnAgent?.nativeMode !== "compact") {
      session.localStartedGeneration = session.localCarrier?.generation;
      session.rebuildSummary = undefined;
      session.localContext = undefined;
      session.pendingWorkflows = undefined;
    }
    this.starts.release(session);
    session.pendingMessageId = undefined;
    session.activeTurnId = turnId;
    session.status = "running";
    if (
      session.ordinaryNativeTurn &&
      session.persistent &&
      session.nativeId &&
      session.turnAgent?.main === "codex" &&
      !this.remote.has(session)
    )
      this.publicReceipts.set(
        session,
        new PublicReceipt(session.nativeId, turnId),
      );
    if (session.turnAgent?.nativeMode === "plan")
      this.plans.set(
        session,
        new NativePlanOutput((delta, itemId) =>
          this.emit("message.delta", session, { delta }, { turnId, itemId }),
        ),
      );
    this.activity.set(
      session,
      new TurnActivity((itemId, payload) =>
        this.emit("activity.updated", session, payload, { turnId, itemId }),
      ),
    );
    this.publicProgressItems.set(session, new Set());
    this.onConfirmedStart?.(session, turnId);
  }

  async start(
    session: Session,
    messageId: string,
    context: AssembledContext | undefined,
    selection?: ModelSelection,
    planApi?: RemoteTurn,
    retryOf?: string,
  ): Promise<Record<string, unknown>> {
    if (session.status === "start_unknown") {
      return resultError(
        "turn_state_unknown",
        "Codex may still be running this turn; close the Runner before starting another turn",
      );
    }
    if (
      session.activeTurnId ||
      session.status === "starting" ||
      session.status === "running" ||
      session.status === "interrupt_requested"
    ) {
      return resultError(
        "turn_active",
        "This session already has an active turn",
      );
    }

    if (!context) {
      if (session.turnAgent?.nativeMode !== "compact" || planApi || selection)
        return resultError("capability_unavailable", "Missing request context");
      session.compaction = {};
      session.ordinaryNativeTurn = false;
    }
    this.emit("message.created", session, {
      messageId,
      role: "user",
      text: context?.request ?? "/compact",
    });
    session.status = "starting";
    this.emit("turn.starting", session, {
      status: "starting",
      ...(context ? { context: context.audit } : { nativeMode: "compact" }),
      ...(context?.memoryScopes ? { memoryScopes: context.memoryScopes } : {}),
    });
    if (planApi && context) {
      const turnId = randomUUID();
      const control = new AbortController();
      this.remote.set(session, control);
      this.confirmStarted(session, turnId, retryOf);
      void this.runApi(session, turnId, control, context.prompt, planApi).catch(
        () => this.release(session),
      );
      return {
        ok: true,
        sessionId: session.id,
        threadId: session.threadId,
        turnId,
      };
    }
    return this.starts.start(
      session,
      messageId,
      context?.nativeInput?.text ?? context?.prompt ?? "",
      selection,
      (id) => this.confirmStarted(session, id),
      commandMessage,
      context?.nativeInput?.references,
    );
  }

  private async runApi(
    session: Session,
    turnId: string,
    control: AbortController,
    prompt: string,
    generate: RemoteTurn,
  ) {
    const signal = control.signal;
    const itemId = randomUUID();
    let streamed = false;
    const assertActive = () => {
      signal.throwIfAborted();
      if (
        this.remote.get(session) !== control ||
        session.activeTurnId !== turnId ||
        session.status !== "running"
      )
        throw new ProviderFailure("binding_changed");
    };
    let response: CompletionResult | undefined;
    let code = "provider_network";
    try {
      response = await generate(
        prompt,
        signal,
        (firstResponse) => {
          assertActive();
          const agent = session.turnAgent;
          if (!agent?.handoffTool || !agent.handoff)
            throw new ProviderFailure("binding_changed");
          this.emit(
            "item.completed",
            session,
            {
              method: "corax.read_handoff.v1",
              handoff: agent.handoff,
              firstResponse,
            },
            { turnId, itemId: randomUUID() },
          );
        },
        (delta, apiSample) => {
          assertActive();
          this.emit(
            "message.delta",
            session,
            { delta, ...(apiSample ? { apiSample } : {}) },
            { turnId, itemId },
          );
          streamed = true;
        },
      );
      assertActive();
    } catch (error) {
      response = undefined;
      if (error instanceof ProviderFailure) code = error.message;
    }
    if (this.remote.get(session) !== control || session.activeTurnId !== turnId)
      return;
    this.remote.delete(session);
    const output = response?.text;
    if (
      output &&
      !signal.aborted &&
      response?.responses.some((r) => r.model !== null || r.usage !== null)
    )
      this.emit(
        "agent.observed",
        session,
        { version: 1, kind: "api", responses: response.responses },
        { turnId },
      );
    if (output && !streamed && !signal.aborted)
      this.emit(
        "message.delta",
        session,
        { delta: output },
        { turnId, itemId },
      );
    const status = control.signal.aborted
      ? "interrupted"
      : output && !signal.aborted
        ? "completed"
        : "failed";
    this.handleCompleted(session, {}, { id: turnId, status }, turnId, code);
  }

  async interrupt(session: Session): Promise<Record<string, unknown>> {
    if (session.status === "start_unknown" || session.status === "starting") {
      return resultError(
        "turn_state_unknown",
        "Codex turn state is not confirmed yet",
      );
    }
    if (!session.activeTurnId)
      return resultError("no_active_turn", "This session has no active turn");

    const activeTurnId = session.activeTurnId;
    if (session.status === "interrupt_requested")
      return { ok: true, sessionId: session.id, turnId: activeTurnId };
    session.status = "interrupt_requested";
    this.emit(
      "turn.interrupt_requested",
      session,
      { requested: true },
      { turnId: activeTurnId },
    );
    const remote = this.remote.get(session);
    if (remote) {
      remote.abort();
      return { ok: true, sessionId: session.id, turnId: activeTurnId };
    }
    try {
      await this.codex.interruptTurn(
        session.nativeId ?? session.threadId,
        activeTurnId,
      );
    } catch (error) {
      if (
        session.activeTurnId === activeTurnId &&
        session.status === "interrupt_requested"
      ) {
        session.status = "running";
        this.emit("session.status", session, { status: "running" });
      }
      if (
        !session.activeTurnId &&
        session.lastTerminalTurnId === activeTurnId
      ) {
        return {
          ok: true,
          sessionId: session.id,
          turnId: activeTurnId,
          alreadyTerminal: true,
        };
      }
      return resultError("interrupt_failed", commandMessage(error));
    }
    return { ok: true, sessionId: session.id, turnId: activeTurnId };
  }

  handleNotification(session: Session, notification: CodexNotification): void {
    if (this.remote.has(session)) return;
    const params = notification.params;
    const turn = extractRecord(params, "turn");
    const explicitTurnId =
      extractString(params, ["turnId"]) ?? extractString(turn, ["id"]);
    const turnId = explicitTurnId ?? session.activeTurnId;
    const item = extractRecord(params, "item");
    const itemId =
      extractString(params, ["itemId"]) ?? extractString(item, ["id"]);

    if (
      explicitTurnId &&
      (session.settledTurnIds?.has(explicitTurnId) ||
        explicitTurnId === session.lastTerminalTurnId)
    )
      return;
    if (isToolNotification(notification)) {
      if (
        params.threadId !== (session.nativeId ?? session.threadId) ||
        !session.activeTurnId ||
        params.turnId !== session.activeTurnId
      )
        return;
      const input = decodeActivity(notification, session.workspace);
      if (input) this.activity.get(session)?.accept(input);
      return;
    }
    if (notification.method === "turn/started") {
      if (session.compaction) return;
      if (!explicitTurnId) {
        this.emit("codex.notification", session, {
          method: notification.method,
          ignored: "missing_turn_id",
        });
        return;
      }
      if (session.activeTurnId === explicitTurnId) return;
      if (
        session.activeTurnId ||
        (session.status !== "starting" && session.status !== "start_unknown")
      ) {
        this.emit("codex.notification", session, {
          method: notification.method,
          ignored: "turn_start_mismatch",
          incomingTurnId: explicitTurnId,
        });
        return;
      }
      if (!this.starts.accepts(session, explicitTurnId)) return;
      this.confirmStarted(session, explicitTurnId);
      return;
    }

    if (
      notification.method === "item/plan/delta" ||
      (notification.method === "item/completed" && item?.type === "plan")
    ) {
      if (
        session.activeTurnId &&
        params.turnId === session.activeTurnId &&
        params.threadId === (session.nativeId ?? session.threadId)
      )
        this.plans.get(session)?.accept(notification);
      if (notification.method === "item/plan/delta") return;
    }
    if (notification.method === "item/agentMessage/delta") {
      if (
        explicitTurnId &&
        session.activeTurnId &&
        explicitTurnId !== session.activeTurnId
      ) {
        this.emit("codex.notification", session, {
          method: notification.method,
          ignored: "turn_id_mismatch",
          incomingTurnId: explicitTurnId,
          itemId,
        });
        return;
      }
      if (!session.activeTurnId || !explicitTurnId) return;
      this.publicReceipts.get(session)?.observe(notification.method, itemId);
      const delta =
        extractString(params, ["delta", "text"]) ??
        extractString(item, ["delta", "text"]) ??
        "";
      let stream = this.streams.get(session);
      if (!stream) {
        stream = new StreamRedaction((text, id) =>
          this.emit(
            "message.delta",
            session,
            {
              delta: text,
              ...(id && this.publicProgressItems.get(session)?.has(id)
                ? { publicProgress: true }
                : {}),
            },
            { turnId, itemId: id },
          ),
        );
        this.streams.set(session, stream);
      }
      stream.push(delta, itemId);
      return;
    }

    if (
      notification.method === "item/started" ||
      notification.method === "item/completed"
    ) {
      if (!session.activeTurnId || explicitTurnId !== session.activeTurnId)
        return;
      this.publicReceipts
        .get(session)
        ?.observe(notification.method, itemId, item);
      if (
        notification.method === "item/started" &&
        itemId &&
        item?.type === "agentMessage" &&
        item.phase === "commentary"
      )
        this.publicProgressItems.get(session)?.add(itemId);
      if (notification.method === "item/completed")
        this.streams.get(session)?.finish(itemId);
      this.emit(
        notification.method === "item/started"
          ? "item.started"
          : "item.completed",
        session,
        { method: notification.method },
        { turnId, itemId },
      );
      if (notification.method === "item/completed" && itemId)
        this.publicProgressItems.get(session)?.delete(itemId);
      return;
    }

    if (notification.method === "thread/status/changed") {
      this.emit("session.status", session, { status: "changed" });
      return;
    }

    if (notification.method === "turn/completed") {
      this.handleCompleted(session, params, turn, explicitTurnId);
      return;
    }

    this.emit("codex.notification", session, { method: notification.method });
  }

  private handleCompleted(
    session: Session,
    params: Record<string, unknown>,
    turn: Record<string, unknown> | undefined,
    turnId: string | undefined,
    failureCode?: string,
  ): void {
    if (!turnId || !session.activeTurnId || turnId !== session.activeTurnId) {
      this.emit("codex.notification", session, {
        method: "turn/completed",
        ignored: "terminal_turn_mismatch",
        incomingTurnId: turnId,
        activeTurnId: session.activeTurnId,
      });
      return;
    }

    this.streams.get(session)?.finishAll();
    this.plans.get(session)?.finish();
    this.activity.get(session)?.finish();
    const compact = session.compaction;
    const receipt = this.publicReceipts.get(session);
    this.release(session);
    const status =
      extractString(turn, ["status"]) ?? extractString(params, ["status"]);
    if (
      compact &&
      status === "completed" &&
      (!compact.confirmed || compact.invalid)
    )
      failureCode = "compact_unconfirmed";
    const outcome =
      status === "failed" || failureCode === "compact_unconfirmed"
        ? "failed"
        : status === "interrupted" ||
            status === "cancelled" ||
            status === "canceled"
          ? "interrupted"
          : status === "completed"
            ? "completed"
            : "unknown";
    session.status =
      outcome === "completed"
        ? "idle"
        : outcome === "interrupted"
          ? "interrupted"
          : "failed";
    if (
      outcome !== "failed" ||
      !failureCode ||
      ![
        "provider_response",
        "provider_network",
        "provider_idle_timeout",
        "provider_first_timeout",
        "provider_deadline",
        "provider_timeout",
      ].includes(failureCode)
    )
      session.retrySource = undefined;
    const sessionTitle = this.initialSessionTitle(session, turn, outcome);
    this.emit(
      outcome === "completed"
        ? "turn.completed"
        : outcome === "interrupted"
          ? "turn.interrupted"
          : "turn.failed",
      session,
      {
        code:
          outcome === "unknown"
            ? "unknown_turn_terminal_status"
            : outcome === "failed"
              ? (failureCode ??
                chatFailureCode(
                  params,
                  turn,
                  session.nativeId ?? session.threadId,
                  turnId,
                  !compact && session.turnAgent?.main === "codex",
                ))
              : undefined,
        status: status ?? "missing",
        ...(session.retrySource
          ? { retryMessageId: session.retrySource.messageId }
          : {}),
        ...session.turnAgent,
      },
      {
        turnId,
        ...(sessionTitle ? { sessionTitle } : {}),
        publicReceipt:
          outcome === "completed" ? receipt?.finish(turn?.items) : undefined,
      },
    );
    session.settledTurnIds ??= new Set();
    session.settledTurnIds.add(turnId);
    if (session.settledTurnIds.size > 128)
      session.settledTurnIds.delete(
        session.settledTurnIds.values().next().value!,
      );
    session.lastTerminalTurnId = turnId;
    session.compactAfter =
      session.ordinaryNativeTurn &&
      !writablePermission(session.turnAgent?.chatPermission) &&
      outcome === "completed"
        ? turnId
        : undefined;
    session.activeTurnId = undefined;
  }

  private initialSessionTitle(
    session: Session,
    turn: Record<string, unknown> | undefined,
    outcome: "completed" | "interrupted" | "failed" | "unknown",
  ): string | undefined {
    if (
      outcome !== "completed" ||
      session.historySource !== "corax" ||
      session.title ||
      !this.store ||
      !Array.isArray(turn?.items)
    )
      return;
    try {
      const history = this.store.recentHistory(session.id, session.threadId);
      if (history.truncated || history.rounds.length !== 1) return;
    } catch {
      return;
    }
    const visible = safePublicTurn(turn.items);
    if (!visible || visible.filtered) return;
    const question = visible.messages.find(
      (message) => message.role === "user",
    );
    if (
      !question ||
      !visible.messages.some((message) => message.role === "assistant")
    )
      return;
    const title = normalizeSessionTitle(question.text);
    return title || undefined;
  }
}
