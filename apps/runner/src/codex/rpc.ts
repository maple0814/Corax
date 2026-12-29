export type CodexFailureCode =
  | "codex_not_found"
  | "codex_spawn_failed"
  | "codex_initialize_failed"
  | "codex_auth_required"
  | "codex_timeout"
  | "codex_protocol_error"
  | "codex_process_exited"
  | "codex_rpc_rejected"
  | "codex_backpressure";

export class CodexFailure extends Error {
  constructor(readonly code: CodexFailureCode) {
    super(code);
  }
}

export class CodexRpcError extends CodexFailure {
  constructor(
    readonly method: string,
    readonly rpcCode: number | undefined,
    readonly detail: string,
  ) {
    super(
      isAuthenticationError(detail, rpcCode)
        ? "codex_auth_required"
        : method === "initialize"
          ? "codex_initialize_failed"
          : "codex_rpc_rejected",
    );
    this.name = "CodexRpcError";
  }
}

export function isAuthenticationError(detail: unknown, code?: number): boolean {
  return (
    code === 401 ||
    (typeof detail === "string" &&
      /\b(401|unauthorized|unauthenticated|not authenticated|authentication (?:failed|required)|invalid_api_key|login required|not logged in)\b/i.test(
        detail,
      ))
  );
}

export type CodexNotification = {
  method: string;
  params: Record<string, unknown>;
};
export type CodexServerRequest = {
  id: number | string;
  method: string;
  params: Record<string, unknown>;
};
export type RpcResponse = {
  id: number;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
};
type RpcFrame =
  | { kind: "response"; value: RpcResponse }
  | { kind: "notification"; value: CodexNotification }
  | { kind: "request"; value: CodexServerRequest };

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function decodeRpc(line: string): RpcFrame | undefined {
  let frame: unknown;
  try {
    frame = JSON.parse(line);
  } catch {
    return undefined;
  }
  if (
    !isRecord(frame) ||
    (frame.jsonrpc !== undefined && frame.jsonrpc !== "2.0")
  )
    return undefined;
  const { id, method, result, error, params } = frame;
  if (method !== undefined) {
    if (
      typeof method !== "string" ||
      !method ||
      method.length > 256 ||
      result !== undefined ||
      error !== undefined
    )
      return undefined;
    if (id !== undefined)
      return (typeof id === "number" && Number.isSafeInteger(id)) ||
        (typeof id === "string" && id.length > 0 && id.length <= 128)
        ? params !== undefined && !isRecord(params)
          ? undefined
          : {
              kind: "request",
              value: { id, method, params: params ?? {} },
            }
        : undefined;
    if (params != null && !isRecord(params)) return undefined;
    return { kind: "notification", value: { method, params: params ?? {} } };
  }
  if (typeof id !== "number" || !Number.isSafeInteger(id)) return undefined;
  if (isRecord(result) && error === undefined)
    return { kind: "response", value: { id, result } };
  if (
    result === undefined &&
    isRecord(error) &&
    typeof error.code === "number" &&
    typeof error.message === "string"
  )
    return {
      kind: "response",
      value: { id, error: { code: error.code, message: error.message } },
    };
  return undefined;
}

export function extractString(
  value: unknown,
  keys: string[],
): string | undefined {
  if (!isRecord(value)) return undefined;
  for (const key of keys) if (typeof value[key] === "string") return value[key];
  return undefined;
}

export function extractRecord(
  value: unknown,
  key: string,
): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  const record = value[key];
  return isRecord(record) ? record : undefined;
}
