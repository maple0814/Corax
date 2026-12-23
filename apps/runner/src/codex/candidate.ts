import { record, shortText } from "@corax/protocol";
import type { CodexNotification } from "./rpc.js";
import type { CodexAppServer } from "./app-server.js";
// Isolate response routing from chat. Never attach worker output to a conversation.
export async function candidate(
  server: CodexAppServer,
  threadId: string,
  model: string,
  prompt: string,
  signal: AbortSignal,
) {
  let turnId: string | undefined;
  let text = "";
  let settled = false;
  let stopping: string | undefined;
  let timer: NodeJS.Timeout | undefined;
  let interrupted = false;
  const early: CodexNotification[] = [];
  return new Promise<string>((resolve, reject) => {
    function finish(success = false, reason = "executor_interrupted") {
      if (settled) return;
      settled = true;
      server.off("notification", receive);
      clearTimeout(timer);
      server.off("exit", exited);
      signal.removeEventListener("abort", cancel);

      if (success) resolve(text);
      else reject(new Error(reason));
    }
    function exited() {
      finish(false, stopping);
    }
    function cancel() {
      stop("executor_interrupted");
    }
    function stop(reason: string) {
      if (settled) return;
      stopping ??= reason;
      timer ??= setTimeout(() => {
        void server.stop().then(exited, exited);
      }, 3000);
      if (turnId && !interrupted) {
        interrupted = true;
        void server.interruptTurn(threadId, turnId).catch(() => {});
      }
    }
    function receive(n: CodexNotification) {
      const { params: p, method } = n;
      if (p.threadId !== threadId) return;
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
      if (method === "turn/completed" && record(p.turn) && p.turn.id === turnId)
        return finish(
          !stopping && p.turn.status === "completed" && !!text,
          stopping ??
            (p.turn.status === "completed"
              ? "executor_empty"
              : "executor_failed"),
        );
      if (p.turnId !== turnId || !record(p.item)) return;
      if (
        method === "item/started" &&
        !["userMessage", "reasoning", "agentMessage", "plan"].includes(
          String(p.item.type),
        )
      )
        return stop("executor_tool");
      if (
        method === "item/completed" &&
        p.item.type === "agentMessage" &&
        shortText(p.item.text, 65536)
      )
        text = p.item.text;
    }
    server.on("notification", receive);
    server.on("exit", exited);
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) return finish();
    void server.startTurn(threadId, prompt, { id: model }).then(
      (turn) => {
        turnId = turn.id;
        if (settled) return;
        if (stopping) stop(stopping);
        for (const n of early) receive(n);
      },
      () => stop("executor_start"),
    );
  });
}
