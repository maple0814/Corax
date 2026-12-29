export const codexDeviceVerificationUrl =
  "https://auth.openai.com/codex/device";

export type AgentAuthCommand = {
  type: "agent.auth";
  agent: "codex";
} & ({ action: "status" | "start" } | { action: "cancel"; attemptId: string });

export type AgentAuthState =
  | "unavailable"
  | "signedOut"
  | "chatgpt"
  | "alternate"
  | "waiting"
  | "canceled"
  | "expired"
  | "failed"
  | "unknown";

export type AgentAuthStatus = { agent: "codex" } & (
  | { state: Exclude<AgentAuthState, "waiting"> }
  | {
      state: "waiting";
      attemptId: string;
      userCode?: string;
      verificationUrl?: string;
    }
);

const terminal: readonly string[] = [
  "unavailable",
  "signedOut",
  "chatgpt",
  "alternate",
  "canceled",
  "expired",
  "failed",
  "unknown",
] satisfies Exclude<AgentAuthState, "waiting">[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function isAuthAttemptId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value)
  );
}

export function isCodexDeviceUserCode(value: unknown): value is string {
  return (
    typeof value === "string" && /^[A-Z0-9]{4,5}-[A-Z0-9]{4,5}$/.test(value)
  );
}

export function isAuthVerificationUrl(value: unknown): value is string {
  return typeof value === "string" && /^https:\/\/[^\s]{1,512}$/i.test(value);
}

export function isAgentAuthCommand(value: unknown): value is AgentAuthCommand {
  if (
    !isRecord(value) ||
    value.type !== "agent.auth" ||
    value.agent !== "codex"
  )
    return false;
  const count = Object.keys(value).length;
  if (value.action === "cancel")
    return count === 4 && isAuthAttemptId(value.attemptId);
  return count === 3 && (value.action === "status" || value.action === "start");
}

export function isAgentAuthStatus(value: unknown): value is AgentAuthStatus {
  if (!isRecord(value) || value.agent !== "codex") return false;
  const count = Object.keys(value).length;
  if (value.state === "waiting")
    return (
      isAuthAttemptId(value.attemptId) &&
      (Object.hasOwn(value, "userCode")
        ? count >= 4 && count <= 5 && isCodexDeviceUserCode(value.userCode)
        : count >= 3 && count <= 4) &&
      (!Object.hasOwn(value, "verificationUrl") ||
        isAuthVerificationUrl(value.verificationUrl))
    );
  return (
    count === 2 &&
    typeof value.state === "string" &&
    terminal.includes(value.state)
  );
}
