import { encodeMaterials } from "@corax/protocol";
import { checkHandoff } from "./handoff.js";
import { findSession } from "../persistence/find-session.js";
import { localConversation } from "./local-conversation.js";
import { turnRoute } from "./turn-route.js";
import { resumeBinding, sameBinding } from "./resume-binding.js";
import { createHash } from "node:crypto";
import {
  supports,
  delegationIntent,
  type AgentPolicy,
  isRebuiltHistory,
  isAgentBinding,
  type ContinuityCommand,
  type Continuation,
  type SessionSummary,
  type AgentBinding,
  type CoraxCommand,
} from "@corax/protocol";
import { codexProfile } from "../codex/profile.js";
import { CodexRpcError, type CodexAppServerPort } from "../codex/app-server.js";
import { NativeFailure, verifyPreview } from "../codex/native-history.js";
import { createContextSnapshot } from "../context/context-snapshot.js";
import { publicHistory } from "../context/public-history.js";
import { rebuildDigest } from "../context/rebuild-digest.js";
import { currentImport, importNative } from "./native-import.js";
import type { PersistenceStore } from "../persistence/store-port.js";
import type { Session, SessionEventSink } from "./session-state.js";

const hash = (input: unknown) =>
  createHash("sha256").update(JSON.stringify(input)).digest("hex");
function error(code: string) {
  return {
    ok: false,
    error: { code, message: "Conversation continuity unavailable" },
  };
}
function agentFailure(e: unknown) {
  return error(e instanceof NativeFailure ? e.code : "native_unknown");
}
function session(summary: SessionSummary, b: AgentBinding): Session {
  const { id, threadId, workspace } = summary;
  return {
    ...summary,
    status: "idle",
    nativeId: b.nativeId,
    providerInstance: b.instanceId,
    persistent: true,
    lastTerminalTurnId: b.head,
    contextSnapshot: createContextSnapshot({
      workspace,
      sessionId: id,
      threadId,
    }),
  };
}
export function continuation(
  port: CodexAppServerPort,
  b?: AgentBinding,
): Continuation {
  const profile = codexProfile(port);
  if (!b || !supports(profile, "resume")) return "replay";
  if (b.persistence === "legacy") return "rebuild";
  if (b.instanceId !== profile.instanceId) return "replay";
  if (b.persistence === "temporary" || b.state === "invalid") return "rebuild";
  return "resume";
}
export class Continuity {
  constructor(
    private readonly workspace: string,
    private readonly codex: CodexAppServerPort,
    private readonly sessions: Map<string, Session>,
    private readonly emit: SessionEventSink,
    private readonly store?: PersistenceStore,
  ) {}
  private summary(id: string) {
    return findSession(this.store, this.workspace, id);
  }
  private preview(s: SessionSummary, b: AgentBinding) {
    const history = publicHistory(
      this.store!,
      s.id,
      s.threadId,
      b.persistence === "legacy" ? "legacy-rebuild" : "transfer",
    );
    const summary = history.content;
    const digest = rebuildDigest(
      s.workspace,
      s.id,
      b.generation,
      codexProfile(this.codex).instanceId,
      history.throughSeq,
      summary,
    );
    return { preview: { summary, digest }, throughSeq: history.throughSeq };
  }
  async command(c: ContinuityCommand): Promise<Record<string, unknown>> {
    const native = this.codex.history,
      bindings = this.store?.bindings,
      profile = codexProfile(this.codex);
    if (!this.store || !native || !bindings || !supports(profile, "history"))
      return error("capability_unavailable");
    try {
      if (c.type === "history.native" || c.type === "history.import") {
        const target = currentImport(
          c,
          this.workspace,
          this.store,
          this.sessions,
        );
        const check = () => {
          const current = codexProfile(this.codex);
          if (
            (c.instanceId !== undefined &&
              c.instanceId !== profile.instanceId) ||
            current.instanceId !== profile.instanceId ||
            !supports(current, "history")
          )
            throw new NativeFailure("binding_changed");
          target?.check();
        };
        check();
        let page;
        try {
          page = await native.list(check, target?.nativeId);
        } finally {
          check();
        }
        if (
          target &&
          (page.truncated ||
            page.items.length !== 1 ||
            page.items[0].nativeId !== target.nativeId)
        )
          throw new NativeFailure("native_unknown");
        if (c.type === "history.native")
          return {
            ok: true,
            ...(target ? { sessionId: target.sessionId } : {}),
            nativeHistory: page.items,
            nativeHistoryTruncated: page.truncated,
          };
        const row = page.items.find((item) => item.nativeId === c.nativeId);
        if (!row) return error("session_scope_mismatch");
        if (c.preview) verifyPreview(row, c.preview);
        return await importNative(
          c.nativeId,
          this.workspace,
          { native, instanceId: profile.instanceId, check, preview: c.preview },
          this.store,
          this.sessions,
          this.emit,
        );
      }
      const s = this.summary(c.sessionId),
        b = bindings.latest(c.sessionId);
      if (
        !s ||
        !b ||
        this.sessions.has(s.id) ||
        continuation(this.codex, b) !== "rebuild"
      )
        return error("binding_changed");
      const { preview: rebuild, throughSeq } = this.preview(s, b);
      const intent = `rebuild:${b.generation}`;
      if (bindings.receipt(s.id, intent, rebuild.digest))
        return error("rebuild_uncertain");
      if (c.type === "history.preview")
        return { ok: true, sessionId: s.id, rebuild };
      if (rebuild.digest !== c.digest || this.sessions.size >= 32)
        return error("binding_changed");
      bindings.reserve(s.id, intent, c.digest);
      try {
        const response = await this.codex
          .startThread(this.workspace, false, "user")
          .then(
            (thread) => ({ thread }) as const,
            (cause: unknown) => ({ cause }) as const,
          );
        // Even a rejection may only release the exact intent it belongs to.
        const owner = this.summary(s.id);
        const current = codexProfile(this.codex);
        if (
          this.sessions.has(s.id) ||
          owner?.threadId !== s.threadId ||
          owner.workspace !== s.workspace ||
          current.instanceId !== profile.instanceId ||
          !supports(current, "history") ||
          !supports(current, "resume") ||
          !sameBinding(bindings.latest(s.id), b) ||
          this.preview(owner, b).preview.digest !== c.digest ||
          bindings.receipt(s.id, intent, c.digest)?.error !==
            "turn_state_unknown"
        )
          return error("rebuild_uncertain");
        if ("cause" in response) {
          const { cause } = response;
          if (
            !(cause instanceof CodexRpcError) ||
            cause.method !== "thread/start"
          )
            return error("rebuild_uncertain");
          bindings.releaseRejectedRebuild(s.id, b.generation, c.digest);
          return error(
            cause.code === "codex_auth_required"
              ? cause.code
              : "rebuild_rejected",
          );
        }
        const { thread } = response;
        if (
          thread.id === b.nativeId ||
          bindings.find(profile.instanceId, thread.id)
        )
          return error("rebuild_uncertain");
        const next: AgentBinding = {
          version: 1,
          conversationId: s.id,
          generation: b.generation + 1,
          instanceId: profile.instanceId,
          nativeId: thread.id,
          state: "active",
          persistence: "persistent",
        };
        if (!isAgentBinding(next)) return error("rebuild_uncertain");
        this.emit("session.status", s, {
          status: "idle",
          reason: "history_rebuilt",
          generation: next.generation,
          nativeId: next.nativeId,
          instanceId: next.instanceId,
          ...rebuild,
          throughSeq,
        });
        this.sessions.set(s.id, {
          ...session(s, next),
          rebuildSummary: { summary: rebuild.summary, throughSeq },
        });
      } catch {
        return error("rebuild_uncertain");
      }
      return { ok: true, sessionId: s.id, threadId: s.threadId };
    } catch (e) {
      return agentFailure(e);
    }
  }
  private async resume(id: string, textOnly: boolean) {
    const native = this.codex.history,
      bindings = this.store?.bindings;
    if (!native || !bindings) return error("session_not_found");
    const s = this.summary(id),
      b = bindings.latest(id);
    if (!s || !b) return error("session_not_found");
    if (continuation(this.codex, b) !== "resume")
      return error(
        b.state === "invalid" ? "rebuild_required" : "capability_unavailable",
      );
    if (b.state === "resuming" || this.sessions.size >= 32)
      return error("native_busy");
    if (textOnly) {
      if (b.state === "busy") return error("native_busy");
      if (b.state !== "detached" || bindings.hasRebuildIntent(b))
        return error("native_unknown");
      if (!b.head && b.generation > 1) return error("rebuild_native_first");
      this.sessions.set(id, { ...session(s, b), detachedBinding: b });
      return;
    }
    let rebuildSummary: Session["rebuildSummary"];
    if (!b.head && b.generation > 1) {
      const event = bindings.rebuild(id, b.generation);
      if (
        !isRebuiltHistory(event) ||
        event.generation !== b.generation ||
        (event.nativeId !== undefined &&
          (event.nativeId !== b.nativeId ||
            event.instanceId !== b.instanceId)) ||
        event.digest !==
          rebuildDigest(
            s.workspace,
            id,
            b.generation - 1,
            b.instanceId,
            event.throughSeq,
            event.summary,
          ) ||
        bindings.receipt(id, `rebuild:${b.generation - 1}`, event.digest)
          ?.turnId !== b.nativeId
      )
        return error("native_unknown");
      rebuildSummary = { summary: event.summary, throughSeq: event.throughSeq };
    }
    const failure = await resumeBinding({
      codex: this.codex,
      native,
      bindings,
      summary: s,
      binding: b,
      current: () => this.summary(id),
      emit: this.emit,
    });
    if (failure) return error(failure);
    this.sessions.set(id, { ...session(s, b), rebuildSummary });
  }
  private intent(command: Extract<CoraxCommand, { type: "turn.send" }>) {
    const bindings = this.store?.bindings;
    const { sessionId, messageId, text, selection, executor } = command;
    const fingerprint = hash([
      text,
      selection?.id,
      selection?.effort,
      executor,
      command.main,
      command.handoff,
      ...(command.permission
        ? [
            {
              permission: command.permission.mode,
              instanceId: command.permission.instanceId,
            },
          ]
        : []),
      ...(command.materials
        ? [{ materials: encodeMaterials(command.materials) }]
        : []),
      ...(command.retryOf ? [{ retryOf: command.retryOf }] : []),
      ...(command.handoffTool ? [command.handoffTool] : []),
      ...(command.secondExecutor ? [command.secondExecutor] : []),
      ...(command.historySource ? [command.historySource] : []),
      ...(selection?.serviceTier
        ? [{ serviceTier: selection.serviceTier }]
        : []),
    ]);
    const key = "send:" + messageId;
    if (!bindings || !messageId) return;
    return { bindings, sessionId, messageId, key, fingerprint };
  }
  received(command: Extract<CoraxCommand, { type: "turn.send" }>) {
    const intent = this.intent(command);
    if (!intent) return;
    const { bindings, sessionId, key, fingerprint } = intent;
    const previous = bindings.receipt(sessionId, key, fingerprint);
    if (!previous) return;
    const summary = this.summary(sessionId);
    if (!summary) return error("session_not_found");
    return previous.turnId
      ? {
          ok: true,
          sessionId,
          turnId: previous.turnId,
          threadId: summary.threadId,
        }
      : error(previous.error!);
  }
  async send(
    command: Extract<CoraxCommand, { type: "turn.send" }>,
    operation: (reserve: () => void) => Promise<Record<string, unknown>>,
    policy: () => AgentPolicy,
  ) {
    const previous = this.received(command);
    if (previous) return previous;
    const route = turnRoute(this.codex, command);
    if (route === "capability_unavailable" || route === "model_not_available")
      return error(route);
    const { sessionId } = command;
    const original = this.sessions.get(sessionId);
    if (
      command.retryOf &&
      (!original ||
        original.historySource !== "corax" ||
        original.status !== "failed" ||
        original.lastTerminalTurnId !== command.retryOf ||
        !original.retrySource)
    )
      return error("binding_changed");
    let current = original;
    if (current?.detachedBinding) return error("turn_active");
    if (
      command.historySource === "corax" &&
      current?.historySource !== "corax"
    ) {
      if (
        current?.activeTurnId ||
        current?.status === "starting" ||
        current?.status === "start_unknown"
      )
        return error("turn_active");
      const owner = this.summary(sessionId);
      if (!owner) return error("session_not_found");
      if (this.sessions.size >= 32 && !current) return error("session_limit");
      current = localConversation(owner);
      const { failure } = checkHandoff(this.store, current, command);
      if (failure) return { ...error(failure), sessionId };
      this.sessions.set(sessionId, current);
    }
    if (!current) {
      if (route === "compact") return error("capability_unavailable");
      const owner = this.summary(sessionId);
      if (!owner) return error("session_not_found");
      const { failure } = checkHandoff(this.store, owner, command);
      if (failure) return { ...error(failure), sessionId };
      const textOnly =
        !!command.main &&
        command.main !== "codex" &&
        route === "native" &&
        delegationIntent(command.text, policy()) === "native";
      const failed = await this.resume(sessionId, textOnly);
      if (failed) return { ...failed, sessionId };
    }
    const owner = this.sessions.get(sessionId)!;
    let admitted = false;
    try {
      return await operation(() => {
        const intent = this.intent(command);
        if (intent) {
          intent.bindings.reserve(sessionId, intent.key, intent.fingerprint);
          owner.pendingMessageId = intent.messageId;
        }
        admitted = true;
      });
    } finally {
      if (!owner.activeTurnId && this.sessions.get(sessionId) === owner) {
        if (owner.detachedBinding) this.sessions.delete(sessionId);
        // A rejected cold draft is not a live session. Never discard evidence
        // of a carrier creation or a send that may already have reached its target.
        else if (
          owner !== original &&
          owner.historySource === "corax" &&
          !admitted &&
          !owner.localCarrier &&
          !owner.localPreparing &&
          !owner.localUncertain
        ) {
          if (original) this.sessions.set(sessionId, original);
          else this.sessions.delete(sessionId);
        }
      }
    }
  }

  releaseTextTurn(id: string, turnId: string) {
    const owner = this.sessions.get(id);
    if (owner?.detachedBinding && owner.activeTurnId === turnId)
      this.sessions.delete(id);
  }
}
