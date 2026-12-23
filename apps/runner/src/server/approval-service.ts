import type { PersistenceStore } from "../persistence/store-port.js";
import { randomUUID } from "node:crypto";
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
  sessionId: string;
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
  private readonly pendingById = new Map<string, Entry>();
  private readonly entriesById = new Map<string, Entry>();
  private readonly approvalIdByRpcId = new Map<string, string>();
  private readonly pendingItemKeys = new Set<string>();

  constructor(
    private readonly codex: CodexAppServerPort,
    private readonly emit: SessionEventSink,
    private readonly options: {
      approvalTtlMs?: number;
      store?: Pick<PersistenceStore, "beginApprovalResponse">;
      now?: () => number;
    } = {},
  ) {}

  handleRequest(
    session: Session | undefined,
    request: CodexServerRequest,
  ): void {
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
        threadId: session.threadId,
        turnId: session.activeTurnId,
        workspace: session.workspace,
      },
      randomUUID,
      now,
    );
    if (!decoded.ok) {
      this.reject(
        request.id,
        decoded.code === "approval_unsupported_method" ? -32601 : -32602,
        "Approval request could not be validated",
      );
      return;
    }
    const itemKey = `${session.id}:${decoded.value.turnId}:${decoded.value.itemId}`;
    if (this.pendingItemKeys.has(itemKey)) {
      this.reject(request.id, -32600, "Duplicate pending approval item");
      return;
    }
    const ttl = this.options.approvalTtlMs ?? decoded.value.expiresAt - now;
    const entry = {
      sessionId: session.id,
      itemKey,
      approval: { ...decoded.value, canAccept: false, expiresAt: now + ttl },
      timer: setTimeout(() => {
        try {
          this.expire(entry);
        } catch {
          /* The event sink stopped admission. Recovery owns the unresolved intent. */
        }
      }, ttl),
      status: "requested" as const,
    } satisfies Entry;
    const rpcKey = rpcIdKey(request.id);
    if (this.approvalIdByRpcId.has(rpcKey)) {
      clearTimeout(entry.timer);
      this.reject(request.id, -32600, "Duplicate approval request ID");
      return;
    }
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
      session.threadId !== entry.approval.threadId ||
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
    if (!canRespondToApproval(entry.approval, decision))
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
  }

  settleTurn(sessionId: string, turnId: string): void {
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
    for (const entry of [...this.pendingById.values()]) {
      if (entry.sessionId !== sessionId) continue;
      this.finish(entry, "expired");
    }
  }

  clearAll(): void {
    for (const entry of [...this.pendingById.values()])
      this.finish(entry, "expired");
  }

  private expire(entry: Entry): void {
    if (entry.status !== "requested") return;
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
        sessionId: entry.sessionId,
      });
    } catch {
      this.reject(entry.approval.rpcId, -32000, "Approval intent unavailable");
      this.finish(entry, "failed");
      return errorResult(
        "approval_response_failed",
        "Approval intent unavailable",
      );
    }
    try {
      this.codex.respondToServerRequest(entry.approval.rpcId, { decision });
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
    entry.status = status;
    this.pendingById.delete(entry.approval.approvalId);
    this.pendingItemKeys.delete(entry.itemKey);
    const sessionContext = {
      id: entry.sessionId,
      threadId: entry.approval.threadId,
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
    while (this.entriesById.size > MAX_RETAINED_APPROVALS) {
      const [oldestId, oldest] = this.entriesById.entries().next().value ?? [];
      if (!oldestId || !oldest || oldest.status === "requested") return;
      this.entriesById.delete(oldestId);
      this.approvalIdByRpcId.delete(rpcIdKey(oldest.approval.rpcId));
    }
  }
}
