import type { PersistenceStore } from "../persistence/store-port.js";
import { randomUUID } from "node:crypto";
import {
  MAX_TURN_APPROVALS,
  isChatPermissionMode,
  remoteAgent,
} from "@corax/protocol";
import { codexProfile } from "../codex/profile.js";
import type {
  ApprovalDecision,
  ApprovalEventPayload,
} from "../protocol/envelope.js";
import type {
  CodexAppServerPort,
  CodexServerRequest,
} from "../codex/app-server.js";
import {
  canRespondToApproval,
  decodeApprovalRequest,
} from "../domain/approval/approval.js";
import type { Session, SessionEventSink } from "./session-state.js";

type Entry = {
  callback?: (decision: ApprovalDecision) => void;
  sessionId: string;
  streamThreadId: string;
  itemKey: string;
  approval: NonNullable<
    Extract<ReturnType<typeof decodeApprovalRequest>, { ok: true }>["value"]
  >;
  timer: NodeJS.Timeout;
  status: "requested" | "responded" | "expired" | "cancelled" | "failed";
};

const MAX_PENDING_APPROVALS = 32;
const MAX_RETAINED_APPROVALS = 256;

function errorResult(code: string, message: string) {
  return { ok: false, error: { code, message } };
}

function rpcIdKey(id: number | string): string {
  return `${typeof id}:${String(id)}`;
}

function payloadFor(
  entry: Entry,
  status: ApprovalEventPayload["status"],
  decision?: ApprovalDecision,
): ApprovalEventPayload {
  const approval = entry.approval;
  return {
    approvalId: approval.approvalId,
    kind: approval.kind,
    status,
    canAccept: approval.canAccept,
    availableDecisions: approval.availableDecisions,
    onlyDecision: approval.onlyDecision,
    occurredAt: new Date().toISOString(),
    expiresAt: new Date(approval.expiresAt).toISOString(),
    decision,
    command: approval.command,
    cwd: approval.cwd,
    target: approval.target,
    reason: approval.reason,
  };
}

export class ApprovalService {
  pendingCount(sessionId: string) {
    return [...this.pendingById.values()].filter(
      (entry) => entry.sessionId === sessionId,
    ).length;
  }
  hasOpenDecision() {
    return this.pendingById.size > 0;
  }
  private readonly pendingById = new Map<string, Entry>();
  private readonly entriesById = new Map<string, Entry>();
  private readonly approvalIdByRpcId = new Map<string, string>();
  private readonly pendingItemKeys = new Set<string>();
  private readonly turnRequests = new Map<
    string,
    { turnId: string; keys: Set<string> }
  >();

  constructor(
    private readonly codex: CodexAppServerPort,
    private readonly emit: SessionEventSink,
    private readonly options: {
      approvalTtlMs?: number;
      store?: Pick<PersistenceStore, "beginApprovalResponse">;
      now?: () => number;
    } = {},
  ) {}

  private mayAllow(session: Session): boolean {
    const runtime = session.turnAgent?.runtime;
    const turn = session.turnAgent;
    if (
      session.status !== "running" ||
      !session.nativeApprovalEligible ||
      !turn ||
      turn.nativeMode ||
      turn.chatPermission === "read-only"
    )
      return false;
    if (runtime) {
      const agent =
        runtime === "codex-relay"
          ? "codex"
          : runtime === "claude"
            ? "claude-code"
            : runtime === "grok-build"
              ? "grok-build"
              : "gemini";
      return (
        remoteAgent(turn.main) === agent &&
        isChatPermissionMode(turn.chatPermission)
      );
    }
    return (
      turn.main === "codex" &&
      codexProfile(this.codex).capabilities.includes("approvals")
    );
  }

  invalidateCallback(id: number | string): boolean {
    const approvalId = this.approvalIdByRpcId.get(rpcIdKey(id));
    const pending = approvalId && this.pendingById.get(approvalId);
    if (!pending) return false;
    this.finish(pending, "failed");
    return true;
  }

  handleRequest(
    session: Session | undefined,
    request: CodexServerRequest,
  ): void {
    if (this.invalidateCallback(request.id)) {
      this.reject(request.id, -32600, "Duplicate approval request ID");
      return;
    }
    if (!session) {
      this.reject(
        request.id,
        -32600,
        "Approval does not belong to an active session",
      );
      return;
    }
    if (
      !session.activeTurnId ||
      (session.status !== "running" && session.status !== "interrupt_requested")
    ) {
      this.reject(
        request.id,
        -32600,
        "Approval does not belong to an active turn",
      );
      return;
    }
    if (this.pendingById.size >= MAX_PENDING_APPROVALS) {
      this.reject(request.id, -32000, "Approval capacity reached");
      return;
    }
    const now = this.options.now?.() ?? Date.now();
    const decoded = decodeApprovalRequest(
      request,
      {
        threadId: session.nativeId ?? session.threadId,
        turnId: session.activeTurnId,
        workspace: session.workspace,
        allowOnce: this.mayAllow(session),
      },
      randomUUID,
      now,
    );
    if (!decoded.ok) {
      if (request.method === "mcpServer/elicitation/request") {
        this.codex.respondToServerRequest(request.id, {
          action: "cancel",
          content: null,
          _meta: null,
        });
        return;
      }
      this.reject(
        request.id,
        decoded.code === "approval_unsupported_method" ? -32601 : -32602,
        "Approval request could not be validated",
      );
      return;
    }
    this.register(session, decoded, now);
  }
  requestCodexRelay(
    session: Session,
    request: CodexServerRequest,
    threadId: string,
    turnId: string,
    callback: NonNullable<Entry["callback"]>,
  ) {
    if (
      session.turnAgent?.runtime !== "codex-relay" ||
      !session.activeTurnId ||
      !this.mayAllow(session) ||
      this.pendingById.size >= MAX_PENDING_APPROVALS
    )
      throw Error("approval_binding_mismatch");
    const now = this.options.now?.() ?? Date.now();
    const decoded = decodeApprovalRequest(
      request,
      { threadId, turnId, workspace: session.workspace, allowOnce: true },
      randomUUID,
      now,
    );
    if (!decoded.ok || decoded.value.kind === "app_access")
      throw Error("approval_invalid_params");
    // Each relay owns a new stdio connection. Its numeric RPC ids are process-local.
    const value = {
      ...decoded.value,
      rpcId: randomUUID(),
      threadId: session.nativeId ?? session.threadId,
      turnId: session.activeTurnId,
    };
    this.register(session, { ok: true, value }, now, callback);
    if (!this.pendingById.has(value.approvalId))
      throw Error("approval_capacity");
  }
  requestClaude(
    session: Session,
    tool: string,
    summary: string,
    callback: (decision: ApprovalDecision) => void,
  ) {
    return this.requestNativeTool(session, "claude", tool, summary, callback);
  }
  requestNativeTool(
    session: Session,
    runtime: "claude" | "gemini" | "grok-build",
    tool: string,
    summary: string,
    callback: (decision: ApprovalDecision) => void,
  ) {
    if (
      session.turnAgent?.runtime !== runtime ||
      !session.activeTurnId ||
      !this.mayAllow(session) ||
      this.pendingById.size >= MAX_PENDING_APPROVALS
    )
      throw Error("approval_binding_mismatch");
    const now = this.options.now?.() ?? Date.now();
    const id = randomUUID();
    this.register(
      session,
      {
        ok: true,
        value: {
          approvalId: id,
          itemId: id,
          rpcId: id,
          method:
            runtime === "claude"
              ? "can_use_tool"
              : "session/request_permission",
          kind: runtime === "claude" ? "claude_tool" : "native_tool",
          threadId: session.nativeId ?? session.threadId,
          turnId: session.activeTurnId,
          startedAtMs: now,
          expiresAt: now + 300000,
          availableDecisions: ["accept", "decline"],
          canAccept: true,
          target: tool,
          reason: summary,
        },
      },
      now,
      callback,
    );
    if (!this.entriesById.has(id)) throw Error("approval_capacity");
  }
  private register(
    session: Session,
    decoded: { ok: true; value: Entry["approval"] },
    now: number,
    callback?: Entry["callback"],
  ) {
    const request = { id: decoded.value.rpcId };
    const itemKey = JSON.stringify([
      session.id,
      decoded.value.turnId,
      decoded.value.itemId,
    ]);
    if (this.pendingItemKeys.has(itemKey)) {
      if (!callback)
        this.reject(request.id, -32600, "Duplicate pending approval item");
      return;
    }
    // The detail cache can evict resolved entries during a long turn. An
    // eviction must never make an already handled RPC actionable again.
    const rpcKey = rpcIdKey(request.id);
    const prior = this.turnRequests.get(session.id);
    const turn =
      prior?.turnId === decoded.value.turnId
        ? prior
        : { turnId: decoded.value.turnId, keys: new Set<string>() };
    if (turn.keys.has(rpcKey) || this.approvalIdByRpcId.has(rpcKey)) {
      if (!callback)
        this.reject(request.id, -32600, "Duplicate approval request ID");
      return;
    }
    if (turn.keys.size >= MAX_TURN_APPROVALS) {
      if (!callback)
        this.reject(request.id, -32000, "Approval capacity reached");
      return;
    }
    const ttl = this.options.approvalTtlMs ?? decoded.value.expiresAt - now;
    const entry = {
      callback,
      sessionId: session.id,
      streamThreadId: session.threadId,
      itemKey,
      approval: { ...decoded.value, expiresAt: now + ttl },
      timer: setTimeout(() => {
        try {
          this.expire(entry);
        } catch {
          /* The event sink stopped admission. Recovery owns the unresolved intent. */
        }
      }, ttl),
      status: "requested" as const,
    } satisfies Entry;
    turn.keys.add(rpcKey);
    this.turnRequests.set(session.id, turn);
    this.pendingById.set(entry.approval.approvalId, entry);
    this.entriesById.set(entry.approval.approvalId, entry);
    this.approvalIdByRpcId.set(rpcKey, entry.approval.approvalId);
    this.pendingItemKeys.add(itemKey);
    this.trimResolved();
    this.emit("approval.requested", session, payloadFor(entry, "requested"), {
      turnId: entry.approval.turnId,
      itemId: entry.approval.itemId,
    });
  }

  respond(
    session: Session,
    approvalId: string,
    decision: ApprovalDecision,
  ): Record<string, unknown> {
    const entry = this.entriesById.get(approvalId);
    if (!entry || entry.sessionId !== session.id)
      return errorResult(
        "approval_not_found",
        "Approval request was not found",
      );
    if (entry.status !== "requested" || !this.pendingById.has(approvalId))
      return errorResult(
        "approval_already_resolved",
        "Approval request already has a final result",
      );
    if (
      (session.nativeId ?? session.threadId) !== entry.approval.threadId ||
      session.activeTurnId !== entry.approval.turnId
    ) {
      this.finish(entry, "expired");
      return errorResult(
        "approval_binding_mismatch",
        "Approval request no longer belongs to the active turn",
      );
    }
    if ((this.options.now?.() ?? Date.now()) >= entry.approval.expiresAt) {
      this.expire(entry);
      return errorResult(
        "approval_already_resolved",
        "Approval request expired",
      );
    }
    if (
      (decision === "accept" && !this.mayAllow(session)) ||
      !canRespondToApproval(entry.approval, decision)
    )
      return errorResult(
        "approval_scope_not_supported",
        "This approval exceeds the confirmed one-time permission scope",
      );
    return this.sendDecision(entry, decision, "responded");
  }

  cancelPendingForTurn(
    session: Session,
    turnId: string,
  ): "none" | "cancelled" | "failed" {
    const entries = [...this.pendingById.values()].filter(
      (entry) =>
        entry.sessionId === session.id && entry.approval.turnId === turnId,
    );
    if (!entries.length) return "none";
    // A turn is stopped as a unit. If any callback cannot cancel, let the
    // caller interrupt the native turn instead of partially answering cards.
    const now = this.options.now?.() ?? Date.now();
    if (
      entries.some(
        ({ approval }) =>
          !canRespondToApproval(approval, "cancel") ||
          now >= approval.expiresAt ||
          approval.threadId !== (session.nativeId ?? session.threadId) ||
          approval.turnId !== session.activeTurnId,
      )
    )
      return "none";
    const results = entries.map((entry) =>
      this.sendDecision(entry, "cancel", "responded"),
    );
    return results.every((result) => result.ok) ? "cancelled" : "failed";
  }

  dispose(): void {
    for (const entry of this.pendingById.values()) clearTimeout(entry.timer);
    this.pendingById.clear();
    this.entriesById.clear();
    this.pendingItemKeys.clear();
    this.approvalIdByRpcId.clear();
    this.turnRequests.clear();
  }

  settleTurn(sessionId: string, turnId: string): void {
    if (this.turnRequests.get(sessionId)?.turnId === turnId)
      this.turnRequests.delete(sessionId);
    for (const entry of [...this.pendingById.values()]) {
      if (entry.sessionId !== sessionId || entry.approval.turnId !== turnId)
        continue;
      // Codex has already declared the turn terminal. The server request may
      // have been disposed on its side, so do not write a late JSON-RPC
      // response that can race with terminal cleanup. The unresolved approval
      // is still recorded as expired for the Corax event stream.
      this.finish(entry, "expired");
    }
  }

  clearForSession(sessionId: string): void {
    this.turnRequests.delete(sessionId);
    for (const entry of [...this.pendingById.values()]) {
      if (entry.sessionId !== sessionId) continue;
      this.finish(entry, "expired");
    }
  }

  clearAll(): void {
    this.turnRequests.clear();
    for (const entry of [...this.pendingById.values()])
      this.finish(entry, "expired");
  }

  private expire(entry: Entry): void {
    if (entry.status !== "requested") return;
    if (!canRespondToApproval(entry.approval, "decline")) {
      if (entry.callback && canRespondToApproval(entry.approval, "cancel")) {
        this.sendDecision(entry, "cancel", "expired");
        return;
      }
      if (!entry.callback)
        this.reject(entry.approval.rpcId, -32000, "Approval expired");
      this.finish(entry, "expired");
      return;
    }
    this.sendDecision(entry, "decline", "expired");
  }

  private sendDecision(
    entry: Entry,
    decision: ApprovalDecision,
    status: "responded" | "expired",
  ): Record<string, unknown> {
    try {
      this.options.store?.beginApprovalResponse({
        ...entry.approval,
        threadId: entry.streamThreadId,
        sessionId: entry.sessionId,
      });
    } catch {
      if (!entry.callback)
        this.reject(
          entry.approval.rpcId,
          -32000,
          "Approval intent unavailable",
        );
      this.finish(entry, "failed");
      return errorResult(
        "approval_response_failed",
        "Approval intent unavailable",
      );
    }
    try {
      if (entry.callback) entry.callback(decision);
      else
        this.codex.respondToServerRequest(
          entry.approval.rpcId,
          entry.approval.kind === "app_access"
            ? {
                action: decision,
                content: decision === "accept" ? {} : null,
                _meta: null,
              }
            : { decision },
        );
    } catch {
      this.finish(entry, "failed");
      return errorResult(
        "approval_response_failed",
        "Approval response failed",
      );
    }
    this.finish(entry, decision === "cancel" ? "cancelled" : status, decision);
    return {
      ok: true,
      sessionId: entry.sessionId,
      approvalId: entry.approval.approvalId,
    };
  }

  private reject(id: number | string, code: number, message: string): void {
    try {
      this.codex.rejectServerRequest(id, code, message);
    } catch {
      // A dead app-server already terminates the pending callback.
    }
  }

  private finish(
    entry: Entry,
    status: "responded" | "expired" | "cancelled" | "failed",
    decision?: ApprovalDecision,
  ): void {
    if (entry.status !== "requested") return;
    clearTimeout(entry.timer);
    if (!entry.callback && status === "expired" && decision === undefined)
      this.codex.forgetServerRequest?.(entry.approval.rpcId);
    entry.callback = undefined;
    entry.status = status;
    this.pendingById.delete(entry.approval.approvalId);
    this.pendingItemKeys.delete(entry.itemKey);
    const sessionContext = {
      id: entry.sessionId,
      threadId: entry.streamThreadId,
      activeTurnId: entry.approval.turnId,
    };
    this.emit(
      "approval.resolved",
      sessionContext,
      payloadFor(entry, status, decision),
      { turnId: entry.approval.turnId, itemId: entry.approval.itemId },
    );
    this.trimResolved();
  }

  private trimResolved(): void {
    if (this.entriesById.size <= MAX_RETAINED_APPROVALS) return;
    for (const [id, entry] of this.entriesById) {
      if (entry.status === "requested") continue;
      this.entriesById.delete(id);
      this.approvalIdByRpcId.delete(rpcIdKey(entry.approval.rpcId));
      if (this.entriesById.size <= MAX_RETAINED_APPROVALS) break;
    }
  }
}
