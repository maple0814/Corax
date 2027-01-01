import {
  isObservation,
  isRunFact,
  isUsage,
  isWorkflowAssessment,
  nativeKey,
  record,
  runEnded,
  type Observation,
  type ObservationOrigin,
  type ReporterObservation,
  type Usage,
} from "@corax/protocol";
import type {
  Session,
  SessionEventContext,
  SessionEventSink,
} from "./session-state.js";
import type { CodexNotification } from "../codex/rpc.js";
import { matchesRootTurn, matchesSpawnSource } from "../codex/child-lineage.js";
import { StreamRedaction } from "../security/stream-redaction.js";
import { redactSensitiveText } from "../security/redaction.js";

type Owner = {
  session: SessionEventContext;
  turn: string;
  origin?: ObservationOrigin;
  reporter?: ReporterObservation;
  child?: {
    resource?: import("@corax/protocol").RuntimeResource;
    parentThread: string;
    parentTurn: string;
    idle: boolean;
    publicItems?: Map<string, "commentary" | "final_answer">;
    progress?: string;
    result?: string;
    redactor?: StreamRedaction;
  };
  model?: string | null;
  rootTurn?: string;
  detachedRoot?: { session: Session; nativeId: string };
};
function readingKey(thread: string, owner: Owner) {
  return JSON.stringify([
    owner.session.id,
    owner.origin ?? owner.rootTurn,
    thread,
    owner.turn,
  ]);
}
export function decodeUsage(raw: unknown): Usage | undefined {
  if (!record(raw) || !record(raw.last) || !record(raw.total)) return;
  const result = {
    input: raw.last.inputTokens,
    total: raw.total.totalTokens,
    window: raw.modelContextWindow ?? null,
    ...(raw.last.outputTokens === undefined
      ? {}
      : { output: raw.last.outputTokens }),
    ...(raw.last.cachedInputTokens === undefined
      ? {}
      : { cachedInput: raw.last.cachedInputTokens }),
    ...(raw.total.inputTokens === undefined
      ? {}
      : { cumulativeInput: raw.total.inputTokens }),
    ...(raw.total.outputTokens === undefined
      ? {}
      : { cumulativeOutput: raw.total.outputTokens }),
    ...(raw.total.reasoningOutputTokens === undefined ||
    raw.total.outputTokens === undefined
      ? {}
      : { cumulativeReasoning: raw.total.reasoningOutputTokens }),
    ...(raw.total.cachedInputTokens === undefined
      ? {}
      : { cumulativeCachedInput: raw.total.cachedInputTokens }),
  };
  return isUsage(result) ? result : undefined;
}
// Register after the dispatch receipt is durable. Never associate by model or message content.
export class AgentObserver {
  private readonly workers = new Map<string, Owner>();
  // A finished native turn must not be claimed by a later root or attempt.
  // At capacity refuse new starts instead of forgetting old identities.
  private readonly childTurns = new Set<string>();
  private readonly latest = new Map<
    string,
    {
      thread: string;
      total: number;
      usage?: Usage;
      compacted: boolean;
      items?: Set<string>;
    }
  >();
  constructor(
    private readonly sessions: ReadonlyMap<string, Session>,
    private readonly emit: SessionEventSink,
  ) {}
  resources(sessionId: string) {
    return [...this.workers.values()].flatMap((owner) =>
      owner.session.id === sessionId && owner.turn && owner.child?.resource
        ? [owner.child.resource]
        : [],
    );
  }
  childCount(sessionId: string) {
    let count = 0;
    for (const owner of this.workers.values())
      if (owner.session.id === sessionId && owner.child && owner.turn)
        count += 1;
    return count;
  }
  // Committed attempts always retain their binding. Only completed child
  // threads are optional: they can be registered again for a later turn.
  private reclaimable(): string[] | undefined {
    const needed = this.workers.size + 1 - 256;
    if (needed <= 0) return [];
    const idle: string[] = [];
    for (const [id, owner] of this.workers) {
      if (owner.child?.idle && !owner.turn) idle.push(id);
      if (idle.length === needed) return idle;
    }
  }
  readonly publish: SessionEventSink = (type, session, payload, ids) => {
    if (type === "agent.observed" && payload.kind === "reporter") {
      if (
        !isObservation(payload) ||
        payload.kind !== "reporter" ||
        payload.phase !== "bound" ||
        this.reserved(payload.nativeThread) ||
        this.workers.has(payload.nativeThread) ||
        this.sessions.get(session.id)?.threadId !== session.threadId
      )
        throw new Error("reporter_unavailable");
      const idle = this.reclaimable();
      if (!idle) throw new Error("reporter_unavailable");
      this.emit(type, session, payload);
      for (const id of idle) this.workers.delete(id);
      this.workers.set(payload.nativeThread, {
        session,
        turn: payload.nativeTurn,
        reporter: payload,
      });
      return;
    }
    this.emit(type, session, payload, ids);
    if (type === "workflow.assessed" && isWorkflowAssessment(payload)) {
      for (const [key, row] of this.workers) {
        const r = row.reporter;
        if (
          row.session.id === session.id &&
          r &&
          r.runId === payload.runId &&
          r.hash === payload.hash &&
          r.revisionId === payload.revisionId &&
          r.model === payload.model
        )
          this.workers.delete(key);
      }
      return;
    }
    if (
      ["turn.completed", "turn.failed", "turn.interrupted"].includes(type) &&
      ids?.turnId
    ) {
      const current = this.sessions.get(session.id);
      for (const [key, row] of this.workers) {
        if (row.session.id !== session.id || row.rootTurn !== ids.turnId)
          continue;
        // Keep only already started children. A detached root can receive
        // public child results, never new children or another child turn.
        if (
          type === "turn.completed" &&
          current &&
          current.threadId === session.threadId &&
          row.child &&
          row.turn
        ) {
          row.detachedRoot = {
            session: current,
            nativeId: current.nativeId ?? current.threadId,
          };
        } else this.workers.delete(key);
      }
      return;
    }
    if (
      type === "session.status" &&
      ["closed", "interrupted", "failed"].includes(String(payload.status))
    ) {
      for (const [key, row] of this.workers)
        if (row.session.id === session.id) this.workers.delete(key);
      return;
    }
    if (type !== "run.fact" || !isRunFact(payload)) return;
    const {
      runId,
      stepId,
      attempt,
      nativeThread: thread,
      nativeTurn: turn,
    } = payload;
    if (
      payload.state === "bound" &&
      stepId &&
      attempt &&
      nativeKey(thread) &&
      nativeKey(turn)
    ) {
      if (this.reserved(thread, session.id) || this.owner(thread)) return;
      this.workers.set(thread, {
        session: { id: session.id, threadId: session.threadId },
        turn,
        origin: { runId, stepId, attempt, thread, turn },
      });
    } else if (
      runEnded(payload) ||
      ["failed", "succeeded", "retry", "cancelled"].includes(payload.state)
    ) {
      for (const [key, row] of this.workers) {
        const scope = row.origin;
        if (
          row.session.id === session.id &&
          scope?.runId === runId &&
          (!stepId || (scope.stepId === stepId && scope.attempt === attempt))
        )
          this.workers.delete(key);
      }
    }
  };
  private reserved(thread: string, except?: string) {
    for (const s of this.sessions.values())
      if (s.id !== except && (s.nativeId ?? s.threadId) === thread) return true;
    return false;
  }
  private owner(id: string): Owner | undefined {
    const worker = this.workers.get(id);
    if (worker) {
      const session = this.sessions.get(worker.session.id);
      if (
        !session ||
        session.threadId !== worker.session.threadId ||
        (worker.detachedRoot
          ? worker.detachedRoot.session !== session ||
            worker.detachedRoot.nativeId !==
              (session.nativeId ?? session.threadId) ||
            !worker.child ||
            !worker.turn
          : worker.rootTurn && session.activeTurnId !== worker.rootTurn) ||
        this.reserved(id, worker.session.id)
      )
        return;
      return worker;
    }
    for (const s of this.sessions.values())
      if (
        (s.nativeId ?? s.threadId) === id &&
        s.activeTurnId &&
        (!s.turnAgent || s.turnAgent.main === "codex")
      )
        return { session: s, turn: s.activeTurnId, rootTurn: s.activeTurnId };
  }
  private record(
    owner: Owner,
    payload: Extract<Observation, { kind: "usage" | "compacted" | "child" }>,
  ) {
    if (owner.reporter) {
      if (payload.kind === "child") return;
      const report = {
        ...owner.reporter,
        ...(payload.kind === "usage"
          ? { phase: "usage", usage: payload.usage }
          : { phase: "compacted" }),
      };
      if (isObservation(report))
        this.emit("agent.observed", owner.session, report);
      return;
    }
    if (owner.origin) payload = { ...payload, origin: owner.origin };
    if (!isObservation(payload)) return;
    this.emit(
      "agent.observed",
      { id: owner.session.id, threadId: owner.session.threadId },
      payload,
      { turnId: owner.rootTurn },
    );
  }
  private registerChild(thread: Record<string, unknown>) {
    const { parentThreadId: parent, id, cwd, model, source } = thread;
    if (
      !nativeKey(parent) ||
      !nativeKey(id) ||
      parent === id ||
      !matchesSpawnSource(source, parent) ||
      this.reserved(id) ||
      this.workers.has(id)
    )
      return false;
    const owner = this.owner(parent);
    if (
      !owner ||
      owner.detachedRoot ||
      !owner.turn ||
      (!owner.rootTurn && !owner.origin) ||
      (owner.rootTurn && this.sessions.get(owner.session.id)?.compaction) ||
      this.sessions.get(owner.session.id)?.workspace !== cwd
    )
      return false;
    const idle = this.reclaimable();
    if (!idle) return false;
    for (const key of idle) this.workers.delete(key);
    this.workers.set(id, {
      ...owner,
      child: { parentThread: parent, parentTurn: owner.turn, idle: false },
      turn: "",
      model:
        typeof model === "string" && /^[\w./:-]{1,128}$/.test(model)
          ? model
          : null,
    });
    return true;
  }
  private parentActive(owner: Owner) {
    if (!owner.child) return false;
    const parent = this.owner(owner.child.parentThread);
    return (
      parent?.turn === owner.child.parentTurn &&
      parent.session.id === owner.session.id &&
      parent.rootTurn === owner.rootTurn &&
      parent.origin === owner.origin
    );
  }
  private finishChild(id: string, owner: Owner) {
    // Idle associations expire with their direct parent turn. Running
    // descendants still own their original turn and can finish independently.
    for (const [key, row] of this.workers) {
      if (
        !row.turn &&
        row.child?.parentThread === id &&
        row.child.parentTurn === owner.turn
      )
        this.workers.delete(key);
    }
    owner.turn = "";
    if (owner.detachedRoot || !this.parentActive(owner))
      this.workers.delete(id);
    else if (owner.child) owner.child.idle = true;
  }
  private observeChild(
    id: string,
    owner: Owner,
    turn: string,
    raw: unknown,
    start: boolean,
  ) {
    if (!owner.child) return true;
    if (start ? !!owner.turn : owner.turn !== turn) return true;
    const identity = JSON.stringify([id, turn]);
    if (start) {
      if (
        !this.parentActive(owner) ||
        this.childTurns.has(identity) ||
        this.childTurns.size >= 65536
      )
        return true;
    }
    const status = start ? "running" : record(raw) ? raw.status : undefined;
    if (
      (status !== "running" &&
        status !== "completed" &&
        status !== "failed" &&
        status !== "interrupted") ||
      (!start && status === "running")
    )
      return true;
    this.record(owner, {
      version: 1,
      kind: "child",
      source: "native_subagent",
      nativeThread: id,
      nativeTurn: turn,
      parent: owner.child.parentThread,
      model: owner.model ?? null,
      status,
      ...(owner.child.progress ? { progress: owner.child.progress } : {}),
      ...(owner.child.result ? { result: owner.child.result } : {}),
    });
    if (start) {
      this.childTurns.add(identity);
      owner.child.resource = {
        generation: crypto.randomUUID(),
        startedAt: Date.now(),
        kind: "child",
        state: "running",
      };
      owner.child.idle = false;
      owner.child.publicItems = new Map();
      owner.child.progress = "";
      owner.child.result = undefined;
      owner.child.redactor = new StreamRedaction((delta, itemId) => {
        if (
          !itemId ||
          owner.child?.publicItems?.get(itemId) !== "commentary" ||
          owner.turn !== turn
        )
          return;
        owner.child.progress = (owner.child.progress + delta).slice(-2_000);
        this.publishChild(id, owner, turn, "running");
      });
      owner.turn = turn;
    } else this.finishChild(id, owner);
    return true;
  }
  private publishChild(
    id: string,
    owner: Owner,
    turn: string,
    status: "running" | "completed" | "failed" | "interrupted",
  ) {
    if (!owner.child || owner.turn !== turn) return;
    this.record(owner, {
      version: 1,
      kind: "child",
      source: "native_subagent",
      nativeThread: id,
      nativeTurn: turn,
      parent: owner.child.parentThread,
      model: owner.model ?? null,
      status,
      ...(owner.child.progress ? { progress: owner.child.progress } : {}),
      ...(owner.child.result ? { result: owner.child.result } : {}),
    });
  }
  private observeChildContent(
    id: string,
    owner: Owner,
    turn: string,
    method: string,
    params: Record<string, unknown>,
  ) {
    const child = owner.child;
    if (!child || owner.turn !== turn) return true;
    const rawItem = params.item;
    const item = record(rawItem) ? rawItem : undefined;
    const itemId = item && nativeKey(item.id) ? item.id : undefined;
    if (method === "item/started") {
      if (
        itemId &&
        item?.type === "agentMessage" &&
        (item.phase === "commentary" || item.phase === "final_answer") &&
        (child.publicItems?.size ?? 0) < 128
      ) {
        child.publicItems ??= new Map();
        child.publicItems.set(itemId, item.phase);
      }
      return true;
    }
    if (method === "item/agentMessage/delta") {
      const id = nativeKey(params.itemId) ? params.itemId : undefined;
      const delta = typeof params.delta === "string" ? params.delta : undefined;
      if (
        id &&
        delta &&
        child.publicItems?.get(id) === "commentary" &&
        Buffer.byteLength(delta) <= 64 * 1024
      )
        child.redactor?.push(delta, id);
      return true;
    }
    if (method !== "item/completed" || !itemId) return true;
    const phase = child.publicItems?.get(itemId);
    if (phase === undefined) return true;
    if (phase === "commentary") child.redactor?.finish(itemId);
    let changed = false;
    if (
      phase === "final_answer" &&
      item?.type === "agentMessage" &&
      typeof item.text === "string" &&
      item.text.trim() &&
      Buffer.byteLength(item.text) <= 64 * 1024
    ) {
      const clean = redactSensitiveText(item.text, 8_000).trim();
      if (clean && Buffer.byteLength(clean) <= 8_000) {
        child.result = clean;
        changed = true;
      }
    }
    child.publicItems?.delete(itemId);
    if (changed) this.publishChild(id, owner, turn, "running");
    return true;
  }
  accept({ method, params: p }: CodexNotification) {
    if (method === "thread/started" && record(p.thread))
      return this.registerChild(p.thread);
    if (!nativeKey(p.threadId)) return false;
    const id = p.threadId,
      owner = this.owner(id),
      nestedTurn = record(p.turn) ? p.turn.id : undefined;
    // A notification may carry the turn in both places. They must identify
    // the same turn; otherwise a stale nested payload could finish or publish
    // against the active top-level turn.
    if (
      p.turnId !== undefined &&
      nestedTurn !== undefined &&
      p.turnId !== nestedTurn
    )
      return false;
    const turn = p.turnId ?? nestedTurn;
    if (!owner || !nativeKey(turn)) return false;
    const root =
      owner.rootTurn ?? owner.origin?.turn ?? owner.reporter?.nativeTurn;
    if (!matchesRootTurn(p.turn, root)) return true;
    const item =
      method === "item/completed" &&
      record(p.item) &&
      p.item.type === "contextCompaction"
        ? p.item
        : undefined;
    if (
      owner.child &&
      owner.turn === turn &&
      !item &&
      (method === "item/started" ||
        method === "item/completed" ||
        method === "item/agentMessage/delta")
    )
      return this.observeChildContent(id, owner, turn, method, p);
    if (
      owner.child &&
      (method === "turn/started" || method === "turn/completed")
    )
      return this.observeChild(
        id,
        owner,
        turn,
        p.turn,
        method === "turn/started",
      );
    if (owner.turn !== turn || owner.detachedRoot) return false;
    const compact = method === "thread/compacted" || !!item;
    if (!compact && method !== "thread/tokenUsage/updated") return false;
    const key = readingKey(id, owner);
    const last = this.latest.get(key);
    if (!last && this.latest.size >= 512) {
      // The oldest entry may be a long-running root. Reclaim only scopes
      // no longer owned by the exact same session, attempt and native turn.
      for (const [saved, { thread }] of this.latest) {
        const current = this.owner(thread);
        if (!current?.turn || readingKey(thread, current) !== saved)
          this.latest.delete(saved);
      }
      if (this.latest.size >= 512) return true;
    }
    const base = { version: 1 as const, nativeThread: id, nativeTurn: turn };
    if (compact) {
      let itemId: string | undefined;
      if (item) {
        if (!nativeKey(item.id) || last?.items?.has(item.id)) return true;
        itemId = item.id;
      }
      if (!last?.compacted) this.record(owner, { ...base, kind: "compacted" });
      // Even adjacent notifications sharing one boundary must retain both
      // identities: a replay of either can arrive after the next usage.
      const items = last?.items ?? new Set<string>();
      if (itemId) {
        items.add(itemId);
        if (items.size > 64) items.delete(items.values().next().value!);
      }
      this.latest.set(key, {
        thread: id,
        total: last?.total ?? -1,
        compacted: true,
        items,
      });
    } else {
      const usage = decodeUsage(p.tokenUsage);
      if (!usage || (last && usage.total < last.total)) return true;
      if (last?.total === usage.total) {
        const prior = last.usage;
        if (!prior || last.compacted) return true;
        const fields = Object.keys(usage) as (keyof Usage)[];
        if (
          !fields.some((k) => usage[k] != null && prior[k] == null) ||
          fields.some(
            (k) =>
              prior[k] != null && usage[k] != null && prior[k] !== usage[k],
          )
        )
          return true;
        Object.assign(usage, {
          ...prior,
          ...usage,
          window: usage.window ?? prior.window,
        });
      }
      this.record(owner, { ...base, kind: "usage", usage });
      this.latest.set(key, {
        thread: id,
        total: usage.total,
        usage,
        compacted: false,
        items: last?.items,
      });
    }
    return true;
  }
}
