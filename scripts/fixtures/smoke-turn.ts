import type {
  CodexAppServer,
  CodexNotification,
} from "../../apps/runner/src/codex/app-server.js";
import { CodexFailure } from "../../apps/runner/src/codex/rpc.js";
import { nativeFailureTag } from "./native-failure.js";

type Failure =
  | "start_rejected"
  | "start_unverified"
  | "start_timeout"
  | "terminal_timeout"
  | "terminal_timeout_after_delta"
  | "early_receipts_incomplete"
  | "process_exited"
  | "invalid_terminal"
  | "interrupted"
  | "missing_delta"
  | "marker_mismatch"
  | `turn_failed:${ReturnType<typeof nativeFailureTag>}`;
class SmokeFailure extends Error {
  constructor(readonly reason: Failure) {
    super(reason);
  }
}
export function smokeReason(error: unknown) {
  return error instanceof SmokeFailure ? error.reason : "unclassified";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function notificationStatus(notification: CodexNotification): unknown {
  const turn = notification.params.turn;
  if (isRecord(turn)) return turn.status;
  return notification.params.status;
}

function notificationThreadId(
  notification: CodexNotification,
): string | undefined {
  return typeof notification.params.threadId === "string"
    ? notification.params.threadId
    : undefined;
}

function notificationDelta(notification: CodexNotification): string {
  if (typeof notification.params.delta === "string")
    return notification.params.delta;
  if (typeof notification.params.text === "string")
    return notification.params.text;
  const item = notification.params.item;
  if (!isRecord(item)) return "";
  if (typeof item.delta === "string") return item.delta;
  return typeof item.text === "string" ? item.text : "";
}

type Receipt = {
  text: string;
  count: number;
  terminal?: "completed" | Failure;
};
function terminal(
  notification: CodexNotification,
): NonNullable<Receipt["terminal"]> {
  const turn = notification.params.turn;
  switch (notificationStatus(notification)) {
    case "completed":
      return "completed";
    case "failed":
      return `turn_failed:${nativeFailureTag(isRecord(turn) ? turn.error : undefined)}`;
    case "interrupted":
      return "interrupted";
    default:
      return "invalid_terminal";
  }
}
export async function verifyTurn(
  codex: Pick<CodexAppServer, "startTurn"> &
    Pick<import("node:events").EventEmitter, "on" | "off" | "once">,
  threadId: string,
  marker: string,
  timeout = 45000,
): Promise<number> {
  const pending = new Map<string, Receipt>();
  let resolve!: (result: Receipt | Failure) => void;
  const finished = new Promise<Receipt | Failure>((done) => {
    resolve = done;
  });
  let turnId: string | undefined;
  let overflow = false;
  const onNotification = (notification: CodexNotification): void => {
    if (notificationThreadId(notification) !== threadId) return;
    const { turn, turnId: explicit } = notification.params;
    const id = isRecord(turn) ? turn.id : explicit;
    if (typeof id !== "string" || (turnId && turnId !== id)) return;
    if (
      notification.method !== "turn/completed" &&
      notification.method !== "item/agentMessage/delta"
    )
      return;
    if (!pending.has(id) && pending.size >= 4) {
      overflow = true;
      return;
    }
    const state = pending.get(id) ?? { text: "", count: 0 };
    if (state.terminal) return;
    pending.set(id, state);
    if (notification.method === "turn/completed") {
      state.terminal = terminal(notification);
      if (turnId === id) resolve(state);
    } else {
      const delta = notificationDelta(notification);
      if (delta) {
        state.count++;
        state.text = (state.text + delta).slice(0, 1024);
      }
    }
  };

  const exit = () => resolve("process_exited");
  const timer = setTimeout(() => {
    if (!turnId) return resolve("start_timeout");
    resolve(
      pending.get(turnId)?.count
        ? "terminal_timeout_after_delta"
        : "terminal_timeout",
    );
  }, timeout);
  codex.on("notification", onNotification);
  codex.once("exit", exit);
  try {
    void codex
      .startTurn(
        threadId,
        `Reply with only this exact text: ${marker}. Do not use tools.`,
      )
      .then(
        (turn) => {
          turnId = turn.id;
          const early = pending.get(turnId);
          pending.clear();
          if (early) pending.set(turnId, early);
          else if (overflow) return resolve("early_receipts_incomplete");
          if (early?.terminal) resolve(early);
        },
        (error: unknown) => {
          if (error instanceof CodexFailure) {
            if (error.code === "codex_timeout") return resolve("start_timeout");
            if (error.code === "codex_process_exited") return exit();
            if (
              error.code === "codex_rpc_rejected" ||
              error.code === "codex_auth_required"
            )
              return resolve("start_rejected");
          }
          resolve("start_unverified");
        },
      );
    const result = await finished;
    if (typeof result === "string") throw new SmokeFailure(result);
    if (result.terminal !== "completed")
      throw new SmokeFailure(result.terminal ?? "invalid_terminal");
    if (!result.count) throw new SmokeFailure("missing_delta");
    if (!result.text.includes(marker))
      throw new SmokeFailure("marker_mismatch");
    return result.count;
  } finally {
    clearTimeout(timer);
    codex.off("notification", onNotification);
    codex.off("exit", exit);
  }
}
