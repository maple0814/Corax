import { randomUUID } from "node:crypto";
import {
  MAX_USER_INPUT_QUESTIONS,
  type UserInputAnswers,
  type UserInputEventPayload,
  type UserInputQuestion,
} from "@corax/protocol";
import type {
  CodexAppServerPort,
  CodexServerRequest,
} from "../codex/app-server.js";
import {
  decodeUserInputRequest,
  validateUserInputAnswers,
} from "../domain/user-input/user-input.js";
import type { Session, SessionEventSink } from "./session-state.js";

type Status = "pending" | "answered" | "expired" | "failed";
type Entry = {
  inputId: string;
  rpcId: number | string;
  sessionId: string;
  streamThreadId: string;
  threadId: string;
  turnId: string;
  itemId: string;
  questions: UserInputQuestion[];
  status: Status;
  delivery?: "sent" | "unknown";
};

const MAX_PENDING_INPUTS = 32;
const MAX_RETAINED_INPUTS = 256;

function errorResult(code: string, message: string) {
  return { ok: false, error: { code, message } };
}

function rpcIdKey(id: number | string): string {
  return `${typeof id}:${String(id)}`;
}

function itemKey(sessionId: string, turnId: string, itemId: string): string {
  return JSON.stringify([sessionId, turnId, itemId]);
}

export class UserInputService {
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
  private readonly inputIdByRpcId = new Map<string, string>();
  private readonly turnRequests = new Map<
    string,
    { turnId: string; rpcIds: Set<string>; itemKeys: Set<string> }
  >();

  constructor(
    private readonly codex: CodexAppServerPort,
    private readonly emit: SessionEventSink,
    private readonly isDraining: () => boolean,
    private readonly createId: () => string = randomUUID,
  ) {}

  private eligible(session: Session): boolean {
    return (
      !this.isDraining() &&
      this.codex.identity?.version === "0.177.4" &&
      session.status === "running" &&
      !!session.activeTurnId &&
      session.ordinaryNativeTurn === true &&
      session.turnAgent?.main === "codex" &&
      session.turnAgent.nativeMode === undefined &&
      !session.detachedBinding
    );
  }

  invalidateCallback(id: number | string): boolean {
    const inputId = this.inputIdByRpcId.get(rpcIdKey(id));
    const entry = inputId && this.pendingById.get(inputId);
    if (!entry) return false;
    this.finish(entry, "failed");
    return true;
  }

  handleRequest(
    session: Session | undefined,
    request: CodexServerRequest,
  ): void {
    if (request.method !== "item/tool/requestUserInput") {
      this.reject(request.id, -32601, "Unsupported request");
      return;
    }
    if (!session || !this.eligible(session)) {
      this.reject(request.id, -32600, "User input is unavailable");
      return;
    }
    const decoded = decodeUserInputRequest(request, {
      threadId: session.nativeId ?? session.threadId,
      turnId: session.activeTurnId!,
    });
    if (!decoded.ok) {
      this.reject(
        request.id,
        decoded.code === "user_input_unsupported_method" ? -32601 : -32602,
        "User input request could not be validated",
      );
      return;
    }
    if (this.pendingById.size >= MAX_PENDING_INPUTS) {
      this.reject(request.id, -32000, "User input capacity reached");
      return;
    }
    const native = decoded.value;
    const rpcKey = rpcIdKey(native.rpcId);
    const current = this.turnRequests.get(session.id);
    const turn =
      current?.turnId === native.turnId
        ? current
        : {
            turnId: native.turnId,
            rpcIds: new Set<string>(),
            itemKeys: new Set<string>(),
          };
    const key = itemKey(session.id, native.turnId, native.itemId);
    if (
      this.inputIdByRpcId.has(rpcKey) ||
      turn.rpcIds.has(rpcKey) ||
      turn.itemKeys.has(key)
    ) {
      this.reject(request.id, -32600, "Duplicate user input request");
      return;
    }
    if (turn.rpcIds.size >= MAX_USER_INPUT_QUESTIONS * 4) {
      this.reject(request.id, -32000, "User input capacity reached");
      return;
    }

    const entry: Entry = {
      inputId: this.createId(),
      rpcId: native.rpcId,
      sessionId: session.id,
      streamThreadId: session.threadId,
      threadId: native.threadId,
      turnId: native.turnId,
      itemId: native.itemId,
      questions: native.questions,
      status: "pending",
    };
    const payload: UserInputEventPayload = {
      inputId: entry.inputId,
      status: "pending",
      questions: entry.questions,
    };
    try {
      this.emit("user_input.requested", session, payload, {
        turnId: entry.turnId,
        itemId: entry.itemId,
      });
    } catch {
      this.reject(request.id, -32000, "User input storage unavailable");
      return;
    }
    turn.rpcIds.add(rpcKey);
    turn.itemKeys.add(key);
    this.turnRequests.set(session.id, turn);
    this.pendingById.set(entry.inputId, entry);
    this.entriesById.set(entry.inputId, entry);
    this.inputIdByRpcId.set(rpcKey, entry.inputId);
    this.trimResolved();
  }

  respond(
    session: Session,
    inputId: string,
    answers: UserInputAnswers,
  ): Record<string, unknown> {
    const entry = this.entriesById.get(inputId);
    if (!entry || entry.sessionId !== session.id)
      return errorResult("user_input_not_found", "User input was not found");
    if (entry.status !== "pending" || !this.pendingById.has(inputId))
      return errorResult(
        "user_input_already_resolved",
        "User input already has a final result",
      );
    if (
      !this.eligible(session) ||
      entry.threadId !== (session.nativeId ?? session.threadId) ||
      entry.turnId !== session.activeTurnId
    ) {
      this.finish(entry, "expired");
      return errorResult(
        "user_input_binding_mismatch",
        "User input no longer belongs to the active turn",
      );
    }
    if (!validateUserInputAnswers(entry.questions, answers))
      return errorResult(
        "user_input_answers_invalid",
        "Answers do not match the pending questions",
      );

    try {
      this.emit(
        "user_input.resolved",
        {
          id: entry.sessionId,
          threadId: entry.streamThreadId,
          activeTurnId: entry.turnId,
        },
        { inputId, status: "answered", answers },
        { turnId: entry.turnId, itemId: entry.itemId },
      );
    } catch {
      this.finish(entry, "failed");
      return errorResult(
        "user_input_response_failed",
        "User input could not be recorded",
      );
    }
    entry.status = "answered";
    this.pendingById.delete(inputId);
    this.inputIdByRpcId.delete(rpcIdKey(entry.rpcId));
    try {
      this.codex.respondToServerRequest(entry.rpcId, {
        answers: Object.fromEntries(
          Object.entries(answers).map(([questionId, values]) => [
            questionId,
            { answers: values },
          ]),
        ),
      });
    } catch {
      entry.delivery = "unknown";
      this.recordDelivery(entry, "unknown");
      return errorResult(
        "user_input_delivery_unknown",
        "Answer delivery is unconfirmed; do not submit it again",
      );
    }
    entry.delivery = "sent";
    try {
      this.emit(
        "user_input.delivery",
        {
          id: entry.sessionId,
          threadId: entry.streamThreadId,
          activeTurnId: entry.turnId,
        },
        { inputId, status: "sent" },
        { turnId: entry.turnId, itemId: entry.itemId },
      );
    } catch {
      entry.delivery = "unknown";
      return errorResult(
        "user_input_delivery_unknown",
        "Answer delivery could not be confirmed; do not submit it again",
      );
    }
    this.trimResolved();
    return { ok: true, sessionId: session.id, inputId };
  }

  settleTurn(sessionId: string, turnId: string): void {
    const tracked = this.turnRequests.get(sessionId);
    if (tracked?.turnId === turnId) this.turnRequests.delete(sessionId);
    for (const entry of [...this.entriesById.values()]) {
      if (entry.sessionId !== sessionId || entry.turnId !== turnId) continue;
      if (entry.status === "pending") this.finish(entry, "expired");
      else if (entry.status === "answered" && entry.delivery === undefined) {
        entry.delivery = "unknown";
        this.recordDelivery(entry, "unknown");
      }
    }
  }

  clearForSession(sessionId: string): void {
    this.turnRequests.delete(sessionId);
    for (const entry of [...this.entriesById.values()]) {
      if (entry.sessionId !== sessionId) continue;
      if (entry.status === "pending") this.finish(entry, "expired");
      else if (entry.status === "answered" && entry.delivery === undefined) {
        entry.delivery = "unknown";
        this.recordDelivery(entry, "unknown");
      }
    }
  }

  clearAll(): void {
    this.turnRequests.clear();
    for (const entry of [...this.entriesById.values()]) {
      if (entry.status === "pending") this.finish(entry, "expired");
      else if (entry.status === "answered" && entry.delivery === undefined) {
        entry.delivery = "unknown";
        this.recordDelivery(entry, "unknown");
      }
    }
  }

  dispose(): void {
    this.clearAll();
    this.pendingById.clear();
    this.entriesById.clear();
    this.inputIdByRpcId.clear();
    this.turnRequests.clear();
  }

  private recordDelivery(entry: Entry, status: "sent" | "unknown"): void {
    try {
      this.emit(
        "user_input.delivery",
        {
          id: entry.sessionId,
          threadId: entry.streamThreadId,
          activeTurnId: entry.turnId,
        },
        { inputId: entry.inputId, status },
        { turnId: entry.turnId, itemId: entry.itemId },
      );
    } catch {
      // The resolved answer is already durable. A later turn terminal records
      // the only safe public conclusion: delivery was not confirmed.
    }
  }

  private finish(entry: Entry, status: "expired" | "failed"): void {
    if (entry.status !== "pending") return;
    entry.status = status;
    this.pendingById.delete(entry.inputId);
    this.inputIdByRpcId.delete(rpcIdKey(entry.rpcId));
    this.codex.forgetServerRequest?.(entry.rpcId);
    try {
      this.emit(
        "user_input.resolved",
        {
          id: entry.sessionId,
          threadId: entry.streamThreadId,
          activeTurnId: entry.turnId,
        },
        { inputId: entry.inputId, status },
        { turnId: entry.turnId, itemId: entry.itemId },
      );
    } catch {
      // Turn/session terminal history remains authoritative during recovery.
    }
    this.trimResolved();
  }

  private reject(id: number | string, code: number, message: string): void {
    try {
      this.codex.rejectServerRequest(id, code, message);
    } catch {
      // The app-server process has already disposed the callback.
    }
  }

  private trimResolved(): void {
    if (this.entriesById.size <= MAX_RETAINED_INPUTS) return;
    for (const [id, entry] of this.entriesById) {
      if (entry.status === "pending") continue;
      this.entriesById.delete(id);
      if (this.entriesById.size <= MAX_RETAINED_INPUTS) break;
    }
  }
}
