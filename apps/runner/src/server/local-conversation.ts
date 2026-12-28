import { createHash, randomUUID } from "node:crypto";
import type { SessionSummary, AgentBinding } from "@corax/protocol";
import { CodexRpcError, type CodexAppServerPort } from "../codex/app-server.js";
import { codexProfile } from "../codex/profile.js";
import { createContextSnapshot } from "../context/context-snapshot.js";
import { publicHistory } from "../context/public-history.js";
import { liveWorkflowContext } from "../context/live-workflow.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { Session } from "./session-state.js";
import { sameBinding, sameCarrier } from "./resume-binding.js";

export function localConversation(summary: SessionSummary): Session {
  return {
    ...summary,
    status: "idle",
    historySource: "corax",
    persistent: false,
    contextSnapshot: createContextSnapshot({
      workspace: summary.workspace,
      sessionId: summary.id,
      threadId: summary.threadId,
    }),
  };
}

export function newLocalConversation(
  workspace: string,
  store: PersistenceStore,
): Session {
  const now = new Date().toISOString();
  const session = localConversation({
    id: randomUUID(),
    threadId: randomUUID(),
    workspace,
    status: "idle",
    createdAt: now,
    updatedAt: now,
  });
  store.saveSession({ ...session, createdAt: now, updatedAt: now });
  return session;
}

// Native identifiers are execution references. Local history remains authoritative.
export async function prepareLocalCarrier(
  session: Session,
  codex: CodexAppServerPort,
  store?: PersistenceStore,
): Promise<string | undefined> {
  if (session.historySource !== "corax") return;
  const bindings = store?.bindings;
  if (!store || !bindings) return "persistence_unavailable";
  if (session.localUncertain || session.localPreparing)
    return "turn_state_unknown";
  const profile = codexProfile(codex);
  const previous = bindings.latest(session.id);
  if (session.localCarrier && !session.localNeedsCarrier) {
    if (
      !sameCarrier(previous, session.localCarrier) ||
      previous?.instanceId !== profile.instanceId
    )
      return "binding_changed";
    const pending = session.pendingWorkflows;
    if (pending?.generation === session.localCarrier.generation) {
      try {
        session.localContext = liveWorkflowContext(
          store,
          session.id,
          session.threadId,
          pending,
        );
      } catch {
        return "event_replay_incomplete";
      }
    }
    return;
  }
  const generation = (previous?.generation ?? 0) + 1;
  const key = `carrier:${generation}`;
  const throughSeq = store.latestSequence(session.id);
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify([
        session.id,
        session.threadId,
        session.workspace,
        profile.instanceId,
        generation,
        throughSeq,
      ]),
    )
    .digest("hex");
  if (bindings.receipt(session.id, key, fingerprint))
    return "turn_state_unknown";
  const history = publicHistory(store, session.id, session.threadId, "local");
  bindings.reserve(session.id, key, fingerprint);
  session.localPreparing = true;
  session.localUncertain = true;
  const current = () => {
    const latest = bindings.latest(session.id);
    return (
      codexProfile(codex).instanceId === profile.instanceId &&
      (previous ? sameBinding(latest, previous) : !latest) &&
      store.latestSequence(session.id) === throughSeq &&
      bindings.receipt(session.id, key, fingerprint)?.error ===
        "turn_state_unknown"
    );
  };
  try {
    let thread;
    try {
      thread = await codex.startThread(session.workspace, false, "user");
    } catch (error) {
      if (
        current() &&
        error instanceof CodexRpcError &&
        error.method === "thread/start"
      ) {
        bindings.rejectCarrier(session.id, generation, fingerprint);
        session.localUncertain = false;
        return error.code === "codex_auth_required"
          ? error.code
          : "session_rejected";
      }
      return "session_create_uncertain";
    }
    if (!current() || bindings.find(profile.instanceId, thread.id))
      return "session_create_uncertain";
    const binding: AgentBinding = {
      version: 1,
      conversationId: session.id,
      generation,
      instanceId: profile.instanceId,
      nativeId: thread.id,
      persistence: "persistent",
      state: "active",
    };
    bindings.commitCarrier(binding, fingerprint);
    session.localCarrier = binding;
    session.nativeId = thread.id;
    session.providerInstance = profile.instanceId;
    session.localContext = {
      summary: history.content,
      throughSeq: history.throughSeq,
      truncated: history.truncated,
    };
    session.localUncertain = false;
    session.localNeedsCarrier = false;
  } catch {
    return "session_create_uncertain";
  } finally {
    session.localPreparing = false;
  }
}
