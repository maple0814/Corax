import { remoteModel, remoteAgent, relayWorkerVersion } from "@corax/protocol";
import {
  isRemoteRef,
  isPlanView,
  type CoraxCommand,
  type CoraxEvent,
} from "@corax/protocol";
import { findSession } from "../persistence/find-session.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import { localConversation } from "./local-conversation.js";

// Only an explicit review can reattach a cold API plan. Opening history is inert.
function readPending(
  workspace: string,
  store: PersistenceStore | undefined,
  command: Extract<CoraxCommand, { type: "plan.review" }>,
) {
  const { sessionId: id, revisionId, hash } = command;
  const owner = findSession(store, workspace, id);
  if (
    !store ||
    !owner ||
    owner.workspace !== workspace ||
    owner.id !== id ||
    owner.status !== "idle" ||
    store.hasRun?.(id, revisionId) !== false
  )
    return;
  const view = store.latestPlan?.(id);
  if (!view || view.review) return;
  const r = view.revision;
  const main = r.mainInstance;
  if (
    !r.policy ||
    !isRemoteRef(main) ||
    main !== r.plannerRef ||
    main !== store.bindings?.lastMain(id) ||
    r.revisionId !== revisionId ||
    r.hash !== hash ||
    !r.executors?.length ||
    !r.executors.every(
      (p) =>
        isRemoteRef(p.ref) &&
        (p.harness === "api" ||
          (p.harness === "codex" &&
            p.version === relayWorkerVersion &&
            remoteAgent(p.ref) === "codex" &&
            ["custom", "custom2"].includes(p.id))),
    )
  )
    return;
  let cursor = 0,
    started: CoraxEvent | undefined,
    proposed: CoraxEvent | undefined,
    completed: CoraxEvent | undefined;
  for (;;) {
    // Sequence numbers are workspace-wide. The store checks global gaps;
    // interleaved events from another conversation are expected here.
    const page = store.listEvents(id, cursor);
    if (!page.events.length) return;
    for (const event of page.events) {
      if (
        event.sessionId !== id ||
        event.threadId !== owner.threadId ||
        event.seq <= cursor
      )
        return;
      if (
        !cursor &&
        (event.type !== "session.started" ||
          event.payload.historySource !== "corax" ||
          event.payload.workspace !== workspace)
      )
        return;
      cursor = event.seq;
      if (
        event.type === "message.created" ||
        event.type === "turn.starting" ||
        event.type === "turn.started"
      ) {
        started = event.type === "turn.started" ? event : undefined;
        proposed = completed = undefined;
      } else if (event.type === "plan.revised") {
        proposed = event;
        completed = undefined;
      } else if (event.type === "turn.completed") completed = event;
      else if (
        event.type === "turn.interrupted" ||
        event.type === "turn.failed" ||
        event.type === "plan.reviewed"
      )
        started = undefined;
    }
    if (!page.hasMore) break;
  }
  if (
    cursor !== store.latestSequence(id) ||
    !started?.turnId ||
    started.payload.main !== main ||
    !proposed ||
    proposed.turnId !== started.turnId ||
    !isPlanView(proposed.payload) ||
    proposed.payload.revision.hash !== hash ||
    completed?.turnId !== started.turnId ||
    completed.payload.main !== main
  )
    return;
  const session = localConversation(owner);
  session.turnAgent = { main, model: remoteModel(main) };
  session.reportMode = r.policy.report;
  return session;
}

export function localPlanReview(...args: Parameters<typeof readPending>) {
  try {
    return readPending(...args);
  } catch {
    return undefined;
  }
}
