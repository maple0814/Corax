import { managedFor } from "@corax/protocol";
import { workspacePathKey } from "../workspace/path-key.js";
import {
  relayProfile,
  handoffTool,
  remoteAgent,
  isRemoteRef,
  type CoraxCommand,
  type Handoff,
} from "@corax/protocol";
import { createHash } from "node:crypto";
import { historyForHandoff } from "../context/public-history.js";
import { liveWorkflowContext } from "../context/live-workflow.js";
import { assembleContext, type SourceText } from "../context/assembler.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import { findSession } from "../persistence/find-session.js";
import type { Session } from "./session-state.js";
import { sameCarrier } from "./resume-binding.js";

type HandoffOwner = Pick<
  Session,
  | "id"
  | "threadId"
  | "workspace"
  | "historySource"
  | "localCarrier"
  | "localStartedGeneration"
  | "localNeedsCarrier"
  | "pendingWorkflows"
>;

// Only public context from the applicable bounded history window.
export function previewHandoff(
  store: PersistenceStore,
  workspace: string,
  sessionId: string,
  target: string,
  historySource?: "corax",
  owner?: HandoffOwner,
  continuation?: { previous: string; generation: string },
): Handoff {
  const session = findSession(store, workspace, sessionId);
  if (
    !session ||
    (owner &&
      (owner.id !== sessionId ||
        owner.workspace !== workspace ||
        owner.threadId !== session.threadId))
  )
    throw new Error("session_scope_mismatch");
  const local = (owner?.historySource ?? historySource) === "corax";
  const carrier = owner?.localCarrier;
  const live =
    local &&
    target === "codex" &&
    carrier &&
    owner.localStartedGeneration === carrier.generation &&
    !owner.localNeedsCarrier;
  const binding = store.bindings?.latest(sessionId);
  if (live && !sameCarrier(binding, carrier))
    throw new Error("binding_changed");
  const {
    history: fit,
    attemptSeq,
    deliveredTurn,
  } = historyForHandoff(
    store,
    sessionId,
    session.threadId,
    local
      ? live
        ? "live-local"
        : "local"
      : target === "codex"
        ? "reuse-native"
        : "transfer",
  );
  const pending = live && owner.pendingWorkflows;
  const { throughSeq, summary, truncated } =
    pending && pending.generation === carrier.generation
      ? liveWorkflowContext(store, sessionId, session.threadId, pending)
      : {
          throughSeq: fit.throughSeq,
          summary: fit.content,
          truncated: fit.truncated,
        };
  // Rejected attempts can push a queued receipt outside the public window,
  // but a newer durable receipt must never be silently dropped.
  if (fit.throughSeq > throughSeq) throw new Error("event_replay_incomplete");
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        live ? "handoff:live:v1" : "handoff:v2",
        workspacePathKey(session.workspace),
        sessionId,
        session.threadId,
        binding?.instanceId,
        binding?.nativeId,
        binding?.generation,
        attemptSeq,
        target,
        throughSeq,
        summary,
        truncated,
      ]),
    )
    .digest("hex");
  const preview = { target, digest, throughSeq, summary, truncated };
  return continuation && continuation.previous === deliveredTurn
    ? liveOffer(preview, continuation.generation)
    : preview;
}

// Both the preview and the admission check read the same durable evidence.
export function readHandoff(...args: Parameters<typeof previewHandoff>) {
  try {
    return { preview: previewHandoff(...args) };
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === "session_scope_mismatch" ||
        error.message === "binding_changed")
    )
      return { failure: error.message } as const;
    return { failure: "event_replay_incomplete" } as const;
  }
}

// Separate the two approvals without changing v2 previews or old receipts.
function toolDigest(preview: Handoff) {
  if (
    remoteAgent(preview.target) ||
    !isRemoteRef(preview.target) ||
    !preview.summary ||
    !preview.throughSeq
  )
    return;
  return createHash("sha256")
    .update(`${handoffTool}:${preview.digest}`)
    .digest("hex");
}

export function handoffOffer(handoff: Handoff) {
  const digest = toolDigest(handoff);
  return digest ? { handoff, handoffToolDigest: digest } : { handoff };
}

export function confirmedHandoff(preview: Handoff, tool?: typeof handoffTool) {
  if (!tool) return preview;
  const digest = toolDigest(preview);
  return digest ? { ...preview, digest } : undefined;
}

function liveOffer(preview: Handoff, generation?: string): Handoff {
  if (!generation || !preview.throughSeq) return preview;
  const digest = createHash("sha256")
    .update(JSON.stringify(["live-remote:v1", generation, preview.digest]))
    .digest("hex");
  return { ...preview, summary: "", truncated: false, live: true, digest };
}
export function sessionTarget(
  session: Session,
  target: string,
  permission: import("@corax/protocol").ChatPermission,
  providers: import("../providers/service.js").Providers,
) {
  const managed = providers.managed();
  const active = managedFor(managed, target);
  const identity = JSON.stringify([
    workspacePathKey(session.workspace),
    session.threadId,
    target,
    permission.instanceId,
    permission.mode,
    active,
    managed?.mcpOutput ?? "reject",
  ]);
  const previous = session.lastTerminalTurnId;
  const generation =
    previous &&
    session.historySource === "corax" &&
    session.status === "idle" &&
    !session.pendingWorkflows &&
    !session.activeTurnId &&
    !session.localUncertain &&
    !session.detachedBinding &&
    storeMatches(providers, target, permission.instanceId)
      ? providers.continuation(session.id, identity, previous)
      : undefined;
  return {
    identity,
    ...(active ? { idleMs: active.idleSeconds * 1000 } : {}),
    sessionId: session.id,
    continuation: previous && generation ? { previous, generation } : undefined,
  };
}
function storeMatches(
  providers: import("../providers/service.js").Providers,
  target: string,
  instanceId: string,
) {
  return (
    relayProfile(providers.resolve(target)?.provider.routing, target)
      ?.instanceId === instanceId
  );
}
// Check before waking a native thread, and again after asynchronous admission.
export function checkHandoff(
  store: PersistenceStore | undefined,
  session: HandoffOwner,
  command: Extract<CoraxCommand, { type: "turn.send" }>,
  continuation?: { previous: string; generation: string },
) {
  const main = command.main ?? "codex";
  if (!store)
    return command.handoff ? { failure: "binding_changed" as const } : {};
  if (!command.handoff) {
    const last = store.bindings?.lastMain(session.id);
    if (last && last !== main) return { failure: "handoff_required" as const };
    if (main === "codex") return {};
    if (store.recentHistory(session.id, session.threadId).throughSeq)
      return { failure: "handoff_required" as const };
  }
  const { preview, failure } = readHandoff(
    store,
    session.workspace,
    session.id,
    main,
    command.historySource,
    session,
  );
  if (!preview) return { failure };
  if (!command.handoff)
    return preview.throughSeq ? { failure: "handoff_required" as const } : {};
  if (
    continuation &&
    !command.handoffTool &&
    preview.digest !== command.handoff
  ) {
    const live = readHandoff(
      store,
      session.workspace,
      session.id,
      main,
      command.historySource,
      session,
      continuation,
    ).preview;
    if (live?.live && live.digest === command.handoff)
      return { transfer: live };
  }
  const transfer = confirmedHandoff(preview, command.handoffTool);
  return transfer?.digest === command.handoff
    ? { transfer }
    : { failure: "binding_changed" as const };
}

export function handoffContext(
  text: string,
  handoff?: Handoff,
  skill?: SourceText,
  planning = false,
  materials?: SourceText,
) {
  const excluded = { text: "", state: "unavailable" } as const;
  return assembleContext({
    planning,
    materials,
    request: { text },
    skill,
    workspace: excluded,
    agents: excluded,
    standards: excluded,
    history: {
      summary: handoff?.summary ?? "",
      throughSeq: handoff?.throughSeq ?? 0,
      truncated: handoff?.truncated ?? false,
    },
  });
}
