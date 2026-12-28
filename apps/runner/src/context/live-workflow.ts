import { isRunFact, runEnded, type RunFact } from "@corax/protocol";
import type { PersistenceStore } from "../persistence/store-port.js";
import { fitPublicHistory } from "./workflow-history.js";

type PendingWorkflow = Pick<
  RunFact,
  "runId" | "revisionId" | "hash" | "index"
> & {
  state: "completed" | "failed" | "interrupted" | "cancelled";
  beforeSeq: number;
};

export type LiveWorkflows = {
  generation: number;
  pending: PendingWorkflow[];
  truncated: boolean;
};

export function queueWorkflow(
  previous: LiveWorkflows | undefined,
  generation: number,
  item: PendingWorkflow,
): LiveWorkflows {
  const current = previous?.generation === generation ? previous : undefined;
  const pending = [...(current?.pending ?? []), item];
  return {
    generation,
    pending: pending.slice(-8),
    truncated: pending.length > 8 || !!current?.truncated,
  };
}

function readReceipt(
  store: PersistenceStore,
  sessionId: string,
  threadId: string,
  item: PendingWorkflow,
) {
  const page = store.listEvents(sessionId, item.beforeSeq);
  const [terminal, next] = page.events;
  if (
    !terminal ||
    terminal.sessionId !== sessionId ||
    terminal.threadId !== threadId ||
    terminal.seq <= item.beforeSeq ||
    terminal.type !== "run.fact" ||
    !isRunFact(terminal.payload) ||
    !runEnded(terminal.payload) ||
    terminal.payload.runId !== item.runId ||
    terminal.payload.revisionId !== item.revisionId ||
    terminal.payload.hash !== item.hash ||
    terminal.payload.index !== item.index ||
    terminal.payload.state !== item.state
  )
    throw new Error("event_replay_incomplete");
  // A large graph may start a second page. Never search past the next event.
  const receipt =
    next ??
    (page.hasMore
      ? store.listEvents(sessionId, terminal.seq).events[0]
      : undefined);
  if (
    !receipt ||
    receipt.sessionId !== sessionId ||
    receipt.threadId !== threadId ||
    (receipt.type === "workflow.graph" &&
      receipt.payload.status !== item.state) ||
    (receipt.type !== "workflow.graph" &&
      receipt.type !== "workflow.unavailable")
  )
    throw new Error("event_replay_incomplete");
  const fit = fitPublicHistory(
    { rounds: [], throughSeq: receipt.seq, truncated: false },
    store,
    receipt,
    terminal,
  );
  return { content: fit.content, seq: receipt.seq };
}

export function liveWorkflowContext(
  store: PersistenceStore,
  sessionId: string,
  threadId: string,
  { pending, truncated }: LiveWorkflows,
) {
  let throughSeq = 0;
  let summary = "";
  for (const item of pending) {
    if (item.beforeSeq < throughSeq) throw new Error("event_replay_incomplete");
    const { content, seq } = readReceipt(store, sessionId, threadId, item);
    throughSeq = seq;
    summary += content;
  }
  if (
    !throughSeq ||
    Buffer.byteLength(summary) > 8000 ||
    Buffer.byteLength(JSON.stringify(summary)) - 2 > 8000
  )
    throw new Error("event_replay_incomplete");
  return { summary, throughSeq, truncated };
}
