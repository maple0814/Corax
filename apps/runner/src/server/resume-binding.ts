import {
  isNativeModel,
  isReasoningLevel,
  supports,
  type AgentBinding,
  type SessionSummary,
  type WorkbenchError,
} from "@corax/protocol";
import { codexProfile } from "../codex/profile.js";
import type { CodexAppServerPort } from "../codex/app-server.js";
import { NativeFailure, type NativePort } from "../codex/native-history.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { Session, SessionEventSink } from "./session-state.js";

type Bindings = NonNullable<PersistenceStore["bindings"]>;
export function sameBinding(
  a: AgentBinding | undefined,
  b: AgentBinding,
): boolean {
  return (
    !!a &&
    a.conversationId === b.conversationId &&
    a.generation === b.generation &&
    a.nativeId === b.nativeId &&
    a.instanceId === b.instanceId &&
    a.head === b.head &&
    a.persistence === b.persistence &&
    a.state === b.state
  );
}
export function sameCarrier(
  a: AgentBinding | undefined,
  b: AgentBinding,
): boolean {
  return (
    !!a &&
    a.conversationId === b.conversationId &&
    a.generation === b.generation &&
    a.nativeId === b.nativeId &&
    a.instanceId === b.instanceId &&
    a.persistence === b.persistence &&
    a.state === b.state
  );
}
function matchesInstance(
  codex: CodexAppServerPort,
  binding: AgentBinding,
): boolean {
  const profile = codexProfile(codex);
  return (
    binding.persistence === "persistent" &&
    profile.instanceId === binding.instanceId &&
    supports(profile, "resume")
  );
}

// The RPC is not a local commit. Its response, including a refusal, belongs
// only to the exact intent that initiated it.
export async function resumeBinding({
  codex,
  native,
  bindings,
  summary,
  binding,
  current,
  emit,
}: {
  codex: CodexAppServerPort;
  native: NativePort;
  bindings: Bindings;
  summary: SessionSummary;
  binding: AgentBinding;
  current: () => SessionSummary | undefined;
  emit: SessionEventSink;
}): Promise<WorkbenchError | undefined> {
  const afterPlan = bindings.hasPlanHead(binding);
  if (afterPlan && !supports(codexProfile(codex), "plan"))
    return "capability_unavailable";
  bindings.transition(binding, "resuming");
  const pending = { ...binding, state: "resuming" as const };
  let failure: WorkbenchError | undefined;
  try {
    await native.resume(
      binding.nativeId,
      binding.head,
      afterPlan,
      bindings.importAnchor(binding),
      bindings.nativeSequence(binding),
    );
  } catch (error) {
    failure = error instanceof NativeFailure ? error.code : "native_unknown";
  }
  try {
    const latest = bindings.latest(summary.id);
    if (!sameBinding(latest, pending)) return "binding_changed";
    const owner = current();
    if (
      owner?.id !== summary.id ||
      owner.threadId !== summary.threadId ||
      owner.workspace !== summary.workspace ||
      !matchesInstance(codex, binding)
    )
      failure = "binding_changed";
    if (failure) {
      bindings.transition(
        pending,
        failure === "native_busy"
          ? "busy"
          : failure === "native_invalid"
            ? "invalid"
            : "unknown",
      );
      return failure;
    }
    emit(
      "session.status",
      summary,
      {
        status: "idle",
        reason: "native_resumed",
        generation: binding.generation,
      },
      { resume: pending },
    );
  } catch {
    // A failed write rolls back the activation. Never overwrite a newer owner.
    if (sameBinding(bindings.latest(summary.id), pending))
      bindings.transition(pending, "unknown");
    return "native_unknown";
  }
}

export function dispatchGuard(
  codex: CodexAppServerPort,
  session: Session,
  bindings?: Bindings,
) {
  if (session.detachedBinding) return () => false;
  if (session.historySource === "corax") {
    const expected = session.localCarrier;
    return () =>
      !session.localUncertain &&
      !session.localPreparing &&
      (!expected
        ? !session.nativeId
        : expected.conversationId === session.id &&
          expected.state === "active" &&
          expected.persistence === "persistent" &&
          expected.nativeId === session.nativeId &&
          expected.instanceId === session.providerInstance &&
          expected.instanceId === codexProfile(codex).instanceId &&
          sameCarrier(bindings?.latest(session.id), expected));
  }
  if (!session.persistent) return () => true;
  const expected = bindings?.latest(session.id);
  return () =>
    !!expected &&
    expected.state === "active" &&
    expected.instanceId === session.providerInstance &&
    expected.nativeId === session.nativeId &&
    matchesInstance(codex, expected) &&
    sameBinding(bindings?.latest(session.id), expected);
}

export function detachedChatGuard(
  codex: CodexAppServerPort,
  session: Session,
  bindings?: Bindings,
) {
  const expected = session.detachedBinding;
  return () =>
    !!expected &&
    expected.state === "detached" &&
    expected.conversationId === session.id &&
    expected.instanceId === session.providerInstance &&
    expected.nativeId === session.nativeId &&
    matchesInstance(codex, expected) &&
    !!bindings &&
    sameBinding(bindings.latest(session.id), expected) &&
    !bindings.hasRebuildIntent(expected);
}

// Read the live adapter, never a previous turn or the catalog default.
export function nativeSelection(
  codex: CodexAppServerPort,
  session: Session,
  bindings?: Bindings,
) {
  if (
    codex.identity?.version !== "0.177.4" ||
    ["starting", "start_unknown", "closed"].includes(session.status) ||
    session.providerInstance !== codexProfile(codex).instanceId ||
    !dispatchGuard(codex, session, bindings)()
  )
    return;
  const nativeId = session.nativeId ?? session.threadId;
  const id = codex.threadModel?.(nativeId);
  if (!isNativeModel(id)) return;
  const effort = codex.threadEffort?.(nativeId);
  return isReasoningLevel(effort) ? { id, effort } : { id };
}
