import type { Steer } from "../harness/worker.js";
import { nativeKey, record, type ChatPermissionMode } from "@corax/protocol";
import { CandidateAnswer } from "./candidate-answer.js";
import { matchesRootTurn } from "./child-lineage.js";
import { CodexRpcError, type CodexNotification } from "./rpc.js";
import type { CodexAppServer } from "./app-server.js";
import { CodexStepFailure } from "./native-failure.js";
const supportedItem = (item: unknown, interactive: boolean) =>
  record(item) &&
  typeof item.type === "string" &&
  (["userMessage", "reasoning", "agentMessage", "plan"].includes(item.type) ||
    (interactive &&
      (item.type === "fileChange" || item.type === "commandExecution")));
// Workers accept only text. A verified, dedicated Codex relay can also
// forward the command and file activity belonging to its own turn.
export async function candidate(
  server: CodexAppServer,
  threadId: string,
  model: string,
  prompt: string,
  signal: AbortSignal,
  bound?: (
    id: { nativeThread: string; nativeTurn: string },
    steer?: Steer,
  ) => void,
  sendSteer?: (turn: string, text: string) => ReturnType<Steer>,
  chat?: {
    mode: ChatPermissionMode;
    activity: (event: CodexNotification) => void;
  },
) {
  let turnId: string | undefined;
  const answer = new CandidateAnswer();
  let settled = false;
  let closedForInput = false;
  let stopping: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  let interrupted = false;
  const early: CodexNotification[] = [];
  return new Promise<string>((resolve, reject) => {
    function finish(
      success: string | false = false,
      reason: string | CodexStepFailure = "executor_interrupted",
    ) {
      if (settled) return;
      settled = true;
      server.off("notification", receive);
      clearTimeout(timer);
      server.off("exit", exited);
      signal.removeEventListener("abort", cancel);

      if (success !== false) resolve(success);
      else reject(typeof reason === "string" ? new Error(reason) : reason);
    }
    function exited() {
      finish(false, "executor_unknown");
    }
    function cancel() {
      stop("executor_interrupted");
    }
    function stop(reason: string) {
      if (settled) return;
      stopping ??= reason;
      // Even isolated candidate threads share the desktop app-server. Only
      // the Runner lifecycle can stop that process and all sibling turns.
      timer ??= setTimeout(() => finish(false, "executor_unknown"), 3000);
      if (turnId && !interrupted) {
        interrupted = true;
        void server.interruptTurn(threadId, turnId).catch(() => {});
      }
    }
    function receive(n: CodexNotification) {
      if (settled) return;
      const { params: p, method } = n;
      if (p.threadId !== threadId) return;
      // Candidate turns are standalone roots, including when notifications
      // race the start reply. Do not let conflicting roots fill the buffer.
      const nested = record(p.turn) ? p.turn.id : undefined;
      if (
        !matchesRootTurn(
          p.turn,
          typeof nested === "string" ? nested : undefined,
        )
      )
        return;
      if (p.turnId !== undefined && nested !== undefined && p.turnId !== nested)
        return;
      if (
        (record(p.thread) && p.thread.id !== threadId) ||
        (record(p.item) && p.itemId !== undefined && p.item.id !== p.itemId)
      )
        return;
      if (!turnId) {
        if (early.length >= 128) return stop("executor_interrupted");
        early.push(n);
        return;
      }
      if (
        (p.turnId !== undefined && p.turnId !== turnId) ||
        (record(p.turn) && p.turn.id !== turnId)
      )
        return;
      if (
        method === "turn/completed" &&
        record(p.turn) &&
        p.turn.id === turnId
      ) {
        const items = p.turn.items;
        if (
          items !== undefined &&
          (!Array.isArray(items) ||
            !items.every((item) => supportedItem(item, !!chat)))
        )
          return finish(false, "executor_tool");
        if (stopping) return finish(false, stopping);
        if (p.turn.status === "failed")
          return finish(false, new CodexStepFailure(p.turn.error));
        if (p.turn.status === "interrupted")
          return finish(false, "executor_interrupted");
        if (p.turn.status !== "completed")
          return finish(false, "executor_failed");
        const result = answer.result(items);
        return "text" in result
          ? finish(result.text)
          : finish(false, result.error);
      }
      if (p.turnId !== turnId) return;
      if (chat && !stopping) {
        try {
          chat.activity(n);
        } catch {
          return stop("executor_interrupted");
        }
      }
      if (!record(p.item)) return;
      if (
        (method === "item/started" || method === "item/completed") &&
        !supportedItem(p.item, !!chat)
      )
        return stop("executor_tool");
      if (
        (method === "item/started" || method === "item/completed") &&
        p.item.type === "agentMessage" &&
        p.item.phase !== "commentary" &&
        p.item.phase !== "partial_answer"
      )
        closedForInput = true;
      if (method === "item/completed" && p.item.type === "agentMessage")
        answer.observe(p.item);
    }
    server.on("notification", receive);
    server.on("exit", exited);
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) return finish();
    const started = server.startTurn(
      threadId,
      prompt,
      { id: model },
      undefined,
      undefined,
      chat?.mode,
    );
    void started.then(
      (turn) => {
        if (settled) return;
        if (!nativeKey(turn.id)) return finish(false, "executor_unknown");
        turnId = turn.id;
        try {
          let ready = false;
          const steer: Steer | undefined = sendSteer
            ? async (text, beforeSend) => {
                if (
                  !ready ||
                  settled ||
                  stopping ||
                  closedForInput ||
                  signal.aborted
                )
                  return "refused";
                closedForInput = true;
                beforeSend();
                return sendSteer(turn.id, text);
              }
            : undefined;
          bound?.({ nativeThread: threadId, nativeTurn: turn.id }, steer);
          if (stopping) stop(stopping);
          for (const n of early) receive(n);
          early.length = 0;
          ready = true;
        } catch {
          return stop("executor_unknown");
        }
      },
      (error) =>
        finish(
          false,
          error instanceof CodexRpcError
            ? "executor_start"
            : "executor_unknown",
        ),
    );
  });
}
