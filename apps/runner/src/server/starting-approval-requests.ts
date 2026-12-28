import type {
  CodexServerRequest,
  CodexAppServerPort,
} from "../codex/app-server.js";
import type { Session } from "./session-state.js";

const MAX_STARTING_APPROVAL_REQUESTS = 64;

function requestKey(id: number | string): string {
  return `${typeof id}:${String(id)}`;
}

export class StartingApprovalRequests {
  private readonly bySession = new Map<
    string,
    Map<string, CodexServerRequest>
  >();

  constructor(
    private readonly codex: CodexAppServerPort,
    private readonly onConfirmed: (
      session: Session,
      request: CodexServerRequest,
    ) => void,
  ) {}

  defer(sessionId: string, request: CodexServerRequest): void {
    let requests = this.bySession.get(sessionId);
    if (!requests) {
      requests = new Map();
      this.bySession.set(sessionId, requests);
    }
    const key = requestKey(request.id);
    if (requests.has(key) || requests.size >= MAX_STARTING_APPROVAL_REQUESTS) {
      this.reject(request.id, -32000, "Approval request capacity reached");
      return;
    }
    requests.set(key, request);
  }

  confirm(session: Session, turnId: string): void {
    const requests = this.take(session.id);
    if (!requests) return;
    const threadId = session.nativeId ?? session.threadId;
    for (const request of requests.values()) {
      if (
        request.params.threadId !== threadId ||
        request.params.turnId !== turnId
      ) {
        this.reject(
          request.id,
          -32602,
          "Approval request could not be correlated with the confirmed turn",
        );
        continue;
      }
      this.onConfirmed(session, request);
    }
  }

  rejectSession(sessionId: string): void {
    const requests = this.take(sessionId);
    if (!requests) return;
    for (const request of requests.values())
      this.reject(
        request.id,
        -32600,
        "Approval does not belong to a confirmed active turn",
      );
  }

  invalidateCallback(id: number | string): boolean {
    const key = requestKey(id);
    for (const [sessionId, requests] of this.bySession) {
      if (!requests.delete(key)) continue;
      if (requests.size === 0) this.bySession.delete(sessionId);
      return true;
    }
    return false;
  }

  clear(): void {
    for (const sessionId of [...this.bySession.keys()])
      this.rejectSession(sessionId);
  }

  private take(sessionId: string): Map<string, CodexServerRequest> | undefined {
    const requests = this.bySession.get(sessionId);
    this.bySession.delete(sessionId);
    return requests;
  }

  private reject(id: number | string, code: number, message: string): void {
    try {
      this.codex.rejectServerRequest(id, code, message);
    } catch {
      // Shutdown owns requests once the native process can no longer reply.
    }
  }
}
