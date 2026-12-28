import { record, type CodexStepFailureCode } from "@corax/protocol";

const codes = {
  usageLimitExceeded: "executor_codex_limit",
  unauthorized: "executor_codex_auth",
  httpConnectionFailed: "executor_codex_connection",
  responseStreamConnectionFailed: "executor_codex_stream_open",
  responseStreamDisconnected: "executor_codex_stream_lost",
  serverOverloaded: "executor_codex_overloaded",
  badRequest: "executor_codex_request",
  internalServerError: "executor_codex_internal",
} as const satisfies Record<string, CodexStepFailureCode>;

// Never use the native message, payload, HTTP status or arbitrary key as a
// classification. The only accepted discriminator is a single known variant.
export function nativeFailureTag(error: unknown) {
  const info =
    record(error) && Object.hasOwn(error, "codexErrorInfo")
      ? error.codexErrorInfo
      : undefined;
  const keys = record(info) ? Object.keys(info) : [info];
  const key = keys[0];
  return keys.length === 1 && knownTag(key) ? key : "unclassified";
}

function knownTag(key: unknown): key is keyof typeof codes {
  return typeof key === "string" && Object.hasOwn(codes, key);
}

// Keep the existing generic message for non-execution consumers. Only the
// executor that witnessed a binding may publish the more specific local code.
export class CodexStepFailure extends Error {
  readonly code: CodexStepFailureCode | undefined;
  constructor(error: unknown) {
    super("executor_failed");
    const tag = nativeFailureTag(error);
    if (tag !== "unclassified") this.code = codes[tag];
  }
}
