import type { CodexTurnFailureCode } from "@corax/protocol";
import { nativeFailureTag } from "./native-failure.js";
import { extractRecord, isAuthenticationError } from "./rpc.js";

const codes = {
  usageLimitExceeded: "codex_turn_limit",
  unauthorized: "codex_auth_required",
  httpConnectionFailed: "codex_turn_connection",
  responseStreamConnectionFailed: "codex_turn_stream_open",
  responseStreamDisconnected: "codex_turn_stream_lost",
  serverOverloaded: "codex_turn_overloaded",
  badRequest: "codex_turn_request",
  internalServerError: "codex_turn_internal",
} as const satisfies Record<
  Exclude<ReturnType<typeof nativeFailureTag>, "unclassified">,
  CodexTurnFailureCode
>;

export function chatFailureCode(
  params: Record<string, unknown>,
  turn: Record<string, unknown> | undefined,
  threadId: string,
  turnId: string,
  main: boolean,
) {
  const error = extractRecord(turn, "error");
  if (!main || !error || !Object.hasOwn(error, "codexErrorInfo"))
    return isAuthenticationError(error?.message)
      ? "codex_auth_required"
      : "codex_turn_failed";
  if (
    params.threadId !== threadId ||
    turn?.id !== turnId ||
    turn.status !== "failed" ||
    (params.status !== undefined && params.status !== turn.status)
  )
    return "codex_turn_failed";
  const tag = nativeFailureTag(error);
  return tag === "unclassified" ? "codex_turn_failed" : codes[tag];
}
