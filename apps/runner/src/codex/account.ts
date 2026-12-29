import { randomUUID } from "node:crypto";
import {
  isCodexDeviceUserCode,
  isAuthVerificationUrl,
  type AgentAuthCommand,
  type AgentAuthState,
  type AgentAuthStatus,
} from "@corax/protocol";
import { CodexRpcError, isRecord } from "./rpc.js";

type Rpc = (
  method: string,
  params: Record<string, unknown>,
) => Promise<Record<string, unknown> | undefined>;
type Start = { stage: "starting"; early: Map<string, boolean> };
type Challenge = {
  stage: "waiting";
  nativeId: string;
  attemptId: string;
  userCode?: string;
  verificationUrl: string;
  timer: NodeJS.Timeout;
};
type Pending = Start | Challenge | { stage: "unknown"; nativeId?: string };
type Result =
  | { ok: true; agentAuth: AgentAuthStatus }
  | { ok: false; error: { code: string; message: string } };
type Settled = Exclude<AgentAuthState, "waiting">;

const ok = (state: Settled): Result => ({
  ok: true,
  agentAuth: { agent: "codex", state },
});
const refuse = (code: "agent_auth_busy" | "agent_auth_stale"): Result => ({
  ok: false,
  error: { code, message: code },
});

function readAccount(response: Record<string, unknown> | undefined): Settled {
  if (typeof response?.requiresOpenaiAuth !== "boolean") return "unknown";
  if (response.account === null)
    return response.requiresOpenaiAuth ? "signedOut" : "alternate";
  if (!isRecord(response.account)) return "unknown";
  switch (response.account.type) {
    case "chatgpt":
      return "chatgpt";
    case "apiKey":
    case "amazonBedrock":
    case "gcp":
      return "alternate";
    default:
      return "unknown";
  }
}

export class CodexAccount {
  private pending?: Pending;
  private last?: "canceled" | "expired" | "failed";
  private active?: Promise<Settled>;
  private closed = false;

  constructor(
    private readonly rpc: Rpc,
    private readonly available: () => boolean,
    private readonly ttlMs = 5 * 60_000,
  ) {}

  private get isAvailable() {
    return !this.closed && this.available();
  }

  private async read(): Promise<Settled> {
    if (!this.active) {
      this.active = this.rpc("account/read", { refreshToken: false })
        .then(readAccount, () => "unknown" as const)
        .finally(() => {
          this.active = undefined;
        });
    }
    const state = await this.active;
    return this.isAvailable ? state : "unavailable";
  }

  async execute(command: AgentAuthCommand): Promise<Result> {
    if (!this.isAvailable) return ok("unavailable");
    if (command.action === "status") return this.status();
    if (command.action === "start") return this.start();
    if (command.action !== "cancel") return refuse("agent_auth_stale");
    if (
      this.pending?.stage !== "waiting" ||
      this.pending.attemptId !== command.attemptId
    )
      return refuse("agent_auth_stale");
    return this.cancel(this.pending, "canceled");
  }

  private async status(): Promise<Result> {
    if (this.pending) return this.project(true);
    const state = await this.read();
    if (this.pending) return this.project(true);
    return ok(state === "signedOut" ? (this.last ?? state) : state);
  }

  private project(includeCode: boolean): Result {
    if (this.pending?.stage !== "waiting") return ok("unknown");
    return {
      ok: true,
      agentAuth: {
        agent: "codex",
        state: "waiting",
        attemptId: this.pending.attemptId,
        verificationUrl: this.pending.verificationUrl,
        ...(includeCode && this.pending.userCode
          ? { userCode: this.pending.userCode }
          : {}),
      },
    };
  }

  private async start(): Promise<Result> {
    if (this.pending) return refuse("agent_auth_busy");
    const start: Start = { stage: "starting", early: new Map() };
    this.pending = start;
    this.last = undefined;
    const status = await this.read();
    if (status !== "signedOut") {
      if (this.pending === start) this.pending = undefined;
      return ok(status);
    }
    try {
      const response = await this.rpc("account/login/start", {
        type: "chatgpt",
      });
      if (!this.isAvailable || this.pending !== start) return ok("unavailable");
      if (!(
        typeof response?.loginId === "string" &&
        response.loginId.length > 0 &&
        response.loginId.length <= 256
      )) {
        this.pending = { stage: "unknown" };
        return ok("unknown");
      }
      const nativeId = response.loginId;
      if (start.early.has(nativeId)) {
        this.finish(start.early.get(nativeId) === true);
        return this.status();
      }
      const deviceCode =
        response.type === "chatgptDeviceCode" &&
        isCodexDeviceUserCode(response.userCode)
          ? response.userCode
          : undefined;
      if (response.type !== "chatgpt" && response.type !== "chatgptDeviceCode")
        return this.cancelNative(nativeId, "failed");
      if (!isAuthVerificationUrl(response.authUrl ?? response.verificationUrl))
        return this.cancelNative(nativeId, "failed");
      const challenge: Challenge = {
        stage: "waiting",
        nativeId,
        attemptId: randomUUID(),
        ...(deviceCode ? { userCode: deviceCode } : {}),
        verificationUrl: (response.authUrl ??
          response.verificationUrl) as string,
        timer: setTimeout(
          () => void this.cancel(challenge, "expired"),
          this.ttlMs,
        ),
      };
      challenge.timer.unref();
      this.pending = challenge;
      return this.project(false);
    } catch (error) {
      if (!this.isAvailable || this.pending !== start) return ok("unavailable");
      // Only a definite RPC rejection allows a new attempt in this process.
      if (error instanceof CodexRpcError) {
        this.finish(false);
        return ok("failed");
      }
      this.pending = { stage: "unknown" };
      return ok("unknown");
    }
  }

  private async cancel(challenge: Challenge, reason: "canceled" | "expired") {
    if (this.pending !== challenge) return refuse("agent_auth_stale");
    clearTimeout(challenge.timer);
    return this.cancelNative(challenge.nativeId, reason);
  }

  private async cancelNative(
    nativeId: string,
    reason: "canceled" | "expired" | "failed",
  ) {
    const request = { stage: "unknown", nativeId } as const;
    this.pending = request;
    try {
      const response = await this.rpc("account/login/cancel", {
        loginId: nativeId,
      });
      if (
        this.isAvailable &&
        this.pending === request &&
        response?.status === "canceled"
      ) {
        this.pending = undefined;
        this.last = reason;
      }
    } catch {
      // Completion might have won the race. Do not retry or assume cancellation.
    }
    if (!this.isAvailable) return ok("unavailable");
    if (this.pending === request) {
      const state = await this.read();
      if (this.pending === request && state === "chatgpt") this.finish(true);
      else if (this.pending === request && state === "signedOut") {
        this.pending = undefined;
        this.last = reason;
      }
    }
    if (this.pending === request) return ok("unknown");
    const result = await this.status();
    // A new challenge from another request is never returned in a stored receipt.
    return result.ok && result.agentAuth.state === "waiting"
      ? this.project(false)
      : result;
  }

  complete(params: Record<string, unknown>): void {
    const { loginId, success } = params;
    const pending = this.pending;
    if (
      !pending ||
      !(
        typeof loginId === "string" &&
        loginId.length > 0 &&
        loginId.length <= 256
      ) ||
      typeof success !== "boolean"
    )
      return;
    if (pending.stage === "starting") {
      if (pending.early.size < 8 && !pending.early.has(loginId))
        pending.early.set(loginId, success);
    } else if (pending.nativeId === loginId) {
      if (pending.stage === "waiting") clearTimeout(pending.timer);
      if (pending.stage === "unknown" && !success) return;
      this.finish(success);
    }
  }

  private finish(success: boolean): void {
    this.pending = undefined;
    this.last = success ? undefined : "failed";
  }

  close(): void {
    this.closed = true;
    if (this.pending?.stage === "waiting") clearTimeout(this.pending.timer);
    this.pending = undefined;
    this.last = undefined;
  }
}
