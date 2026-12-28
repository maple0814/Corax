import { randomUUID } from "node:crypto";
import {
  isImportedHistory,
  type AgentBinding,
  type ContinuityCommand,
  type NativePreview,
} from "@corax/protocol";
import { NativeFailure, type NativePort } from "../codex/native-history.js";
import { createContextSnapshot } from "../context/context-snapshot.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { Session, SessionEventSink } from "./session-state.js";
import { sameBinding } from "./resume-binding.js";
import { findSession } from "../persistence/find-session.js";

type NativeRequest = Extract<
  ContinuityCommand,
  { type: "history.native" | "history.import" }
>;

export function currentImport(
  command: NativeRequest,
  workspace: string,
  store: PersistenceStore,
  sessions: ReadonlyMap<string, Session>,
) {
  if (!("sessionId" in command)) return;
  const { sessionId, instanceId } = command;
  const bindings = store.bindings;
  const binding = bindings?.latest(sessionId);
  if (
    !bindings ||
    !binding ||
    binding.persistence !== "persistent" ||
    binding.instanceId !== instanceId ||
    binding.conversationId !== sessionId ||
    (command.type === "history.import" &&
      (!command.preview || command.nativeId !== binding.nativeId))
  )
    throw new NativeFailure("binding_changed");

  const { nativeId } = binding;
  return {
    nativeId,
    sessionId,
    check() {
      if (
        !sameBinding(bindings.latest(sessionId), binding) ||
        !findSession(store, workspace, sessionId) ||
        bindings.find(instanceId, nativeId) !== sessionId
      )
        throw new NativeFailure("binding_changed");
      if (
        sessions.has(sessionId) ||
        !["detached", "unknown", "busy"].includes(binding.state) ||
        bindings.hasRebuildIntent(binding)
      )
        throw new NativeFailure("native_busy");
    },
  };
}

export async function importNative(
  nativeId: string,
  workspace: string,
  {
    native,
    instanceId,
    check,
    preview,
  }: {
    native: NativePort;
    instanceId: string;
    check: () => void;
    preview?: NativePreview;
  },
  store: PersistenceStore,
  sessions: Map<string, Session>,
  emit: SessionEventSink,
) {
  const { bindings } = store;
  if (!bindings) throw new NativeFailure("capability_unavailable");
  const lookup = (id: string) => findSession(store, workspace, id);
  const existing = bindings.find(instanceId, nativeId);
  const previous = existing ? bindings.latest(existing) : undefined;
  if (
    existing &&
    (!lookup(existing) ||
      sessions.has(existing) ||
      previous?.nativeId !== nativeId ||
      previous.instanceId !== instanceId ||
      previous.state === "resuming" ||
      previous.state === "invalid" ||
      previous.persistence !== "persistent" ||
      bindings.hasRebuildIntent(previous))
  )
    throw new NativeFailure("native_busy");
  const anchor = previous && bindings.importAnchor(previous);
  let result;
  try {
    result = await native.read(nativeId, previous?.head, preview, {
      anchor,
      sequence: previous && bindings.nativeSequence(previous),
    });
  } finally {
    check();
  }
  const current = existing ? bindings.latest(existing) : undefined;
  const { importDigest, ...data } = result;
  if (
    !isImportedHistory(data) ||
    (importDigest === undefined
      ? !!anchor
      : typeof importDigest !== "string" ||
        !/^[a-f0-9]{64}$/.test(importDigest))
  )
    throw new NativeFailure("native_unknown");
  if (
    bindings.find(instanceId, nativeId) !== existing ||
    (existing &&
      (sessions.has(existing) ||
        !current ||
        !lookup(existing) ||
        current.generation !== previous?.generation ||
        current.nativeId !== nativeId ||
        current.instanceId !== instanceId ||
        current.state !== previous.state ||
        current.persistence !== previous.persistence ||
        current.head !== previous.head ||
        bindings.hasRebuildIntent(current)))
  )
    throw new NativeFailure("binding_changed");
  const id = existing ?? randomUUID();
  if (previous?.head === data.head) return { ok: true, sessionId: id };
  // read(after) has already verified the previous head in the same
  // thread. A redacted or clipped public excerpt is not a fork.
  if (!data.messages.length && (!previous?.head || !data.truncated))
    throw new NativeFailure("native_diverged");
  const threadId = existing ? lookup(existing)!.threadId : randomUUID();
  const initialImport = existing
    ? undefined
    : {
        workspace,
        contextSnapshot: createContextSnapshot({
          sessionId: id,
          threadId,
          workspace,
        }),
        binding: {
          version: 1,
          conversationId: id,
          instanceId,
          nativeId,
          generation: 1,
          state: "detached",
          persistence: "persistent",
        } satisfies AgentBinding,
      };
  emit("history.imported", { id, threadId }, data, {
    initialImport,
    importDigest,
  });
  return { ok: true, sessionId: id };
}
