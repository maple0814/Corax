import {
  handoffTool,
  isHandoffToolReceipt,
  isObservation,
  inputsMatchStep,
  isRemoteModel,
  isRunFact,
  remoteAgent,
  isProviderName,
  relayWorkerVersion,
  isSteeringReceipt,
  matchesSteering,
  steerableStep,
  type SteeringStatus,
  runEnded,
  nativeKey,
  type CoraxEvent,
  type RunFact,
  type ReporterObservation,
  type WorkflowAssessment,
  type Usage,
  type ApiObservation,
  type ApiResponseReceipt,
} from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { handoffReceipt, type RecordedContext } from "./recorded-context.js";
import { projectReporter } from "./reporter-projection.js";
import { limitInstances } from "./instance-retention.js";
import { attemptKey, resultUnconfirmed } from "./workflow-attempts.js";
import {
  attemptConnection,
  projectApiResponse,
  recordedConnection,
} from "./api-projection.js";
import { nativeStartReceipt, type NativeReceipt } from "./turn-model.js";
import { startedRecipient, type RunRecipient } from "./recent-run.js";
export type Instance = {
  key: string;
  /** First committed observation in this conversation, not an execution receipt. */
  firstSeq?: number;
  role: "main" | "delegated" | "child" | "local" | "reporter";
  source?: "native_subagent" | "legacy_unknown";
  reporter?: ReporterObservation;
  reporterInstanceId?: string;
  reporterResult?: WorkflowAssessment["result"];
  nativeReceipt?: NativeReceipt;
  recipient?: RunRecipient;
  observedTools?: number;
  activityLimited?: boolean;
  thread?: string;
  turn?: string;
  parent?: string;
  parentKey?: string | null;
  parentFirstSeq?: number;
  root?: string;
  model?: string;
  api?: boolean;
  /** Public request or approved dispatch identity, not a service receipt. */
  connectionId?: string;
  apiReceipt?: ApiObservation;
  start: string;
  updated: string;
  end?: string;
  /** The session ended before this instance received a reconciled terminal fact. */
  reconciliationRequired?: boolean;
  state:
    | "waiting"
    | "running"
    | "stopping"
    | "completed"
    | "failed"
    | "interrupted"
    | "cancelled"
    | "retry"
    | "unknown"
    | "skipped";
  usage?: Usage;
  lastTotal?: number;
  /** Last committed observation event for this instance. */
  observationSeq?: number;
  sampled?: string;
  compacted?: boolean;
  context?: RecordedContext;
  fact?: RunFact;
  worktree?: import("@corax/protocol").PlanWorktree;
  files?: RunFact[];
  dispatchIndex?: number;
  stopRequest?: RunFact;
  steering?: SteeringStatus;
  readAt?: string;
  inputs?: RunFact["inputs"];
  handoff?: string;
  handoffTool?: { verifiedAt?: number; firstResponse?: ApiResponseReceipt };
  output?: string;
  progress?: string;
  result?: string;
};
const primary = (turn: string) => "main:" + turn;
function stepState(f: RunFact, old: Instance): Instance["state"] {
  if (resultUnconfirmed(f.state, f.detail)) return "unknown";
  switch (f.state) {
    case "succeeded":
      return "completed";
    case "retry":
    case "failed":
    case "cancelled":
    case "stopping":
      return f.state;
    case "bound":
      return old.state === "stopping" ? "stopping" : "running";
    case "dispatch":
      return f.harness === "checksum" ? "running" : "waiting";
    default:
      return old.state;
  }
}
export function projectAgents(
  state: ConversationUiState,
  event: CoraxEvent,
): Instance[] | undefined {
  const rows = state.instances ?? [];
  const { type, payload: p, turnId, occurredAt: now } = event;
  function put(row: Instance) {
    return limitInstances([...rows.filter((x) => x.key !== row.key), row]);
  }
  if (
    type === "turn.started" &&
    turnId &&
    (p.source === "native" || p.source === "api")
  ) {
    if (rows.some((x) => x.key === primary(turnId))) return rows;
    const handoff = handoffReceipt(p, state.activeContext);
    const recipient = startedRecipient(event);
    const model = recipient?.source === "native" ? recipient.model : p.model;
    return put({
      key: primary(turnId),
      firstSeq: event.seq,
      role: "main",
      turn: turnId,
      root: primary(turnId),
      thread:
        p.source === "native" && nativeKey(p.nativeThread)
          ? p.nativeThread
          : undefined,
      nativeReceipt: nativeStartReceipt(state, event),
      recipient,
      api: p.source === "api",
      connectionId:
        p.source === "api" && p.nativeThread === undefined
          ? recordedConnection(p.main, p.model)
          : undefined,
      model:
        p.source === "api"
          ? isRemoteModel(model)
            ? model
            : undefined
          : typeof model === "string"
            ? model
            : undefined,
      handoff,
      handoffTool:
        handoff && p.source === "api" && p.handoffTool === handoffTool
          ? {}
          : undefined,
      start: now,
      updated: now,
      state: "running",
      context: state.activeContext,
    });
  }
  if (
    type === "item.completed" &&
    turnId &&
    event.itemId &&
    isHandoffToolReceipt(p)
  ) {
    const main = rows.find((x) => x.key === primary(turnId));
    if (
      state.turnId !== turnId ||
      !main?.handoffTool ||
      main.handoffTool.verifiedAt ||
      main.apiReceipt ||
      (p.firstResponse &&
        (!main.connectionId || main.model !== p.firstResponse.model)) ||
      event.sessionId !== state.sessionId ||
      main.end ||
      main.handoff !== p.handoff ||
      !main.firstSeq ||
      event.seq <= main.firstSeq ||
      !event.threadId ||
      event.threadId !== state.threadId
    )
      return rows;
    return put({
      ...main,
      updated: now,
      handoffTool: {
        verifiedAt: event.seq,
        ...(p.firstResponse ? { firstResponse: p.firstResponse } : {}),
      },
      ...(p.firstResponse ? { sampled: now } : {}),
    });
  }
  if (
    type === "message.delta" &&
    turnId &&
    p.publicProgress !== true &&
    typeof p.delta === "string"
  ) {
    const main = rows.find((x) => x.key === primary(turnId));
    if (main && !main.end)
      return put({
        ...main,
        output: ((main.output ?? "") + p.delta).slice(-4000),
        updated: now,
      });
  }
  if (
    (type === "turn.completed" ||
      type === "turn.failed" ||
      type === "turn.interrupted") &&
    turnId
  )
    return rows.map((x) =>
      x.root === primary(turnId) &&
      !x.end &&
      !(
        type === "turn.completed" &&
        x.role === "child" &&
        x.source === "native_subagent" &&
        x.parentKey
      )
        ? {
            ...x,
            end: now,
            updated: now,
            nativeReceipt:
              x.role === "main" && x.nativeReceipt
                ? { ...x.nativeReceipt, end: event.seq }
                : x.nativeReceipt,
            state:
              x.role === "child"
                ? "unknown"
                : type === "turn.completed"
                  ? "completed"
                  : type === "turn.failed"
                    ? "failed"
                    : "interrupted",
          }
        : x,
    );
  if (
    type === "session.status" &&
    ["interrupted", "failed", "closed"].includes(String(p.status))
  )
    return rows.map((x) =>
      x.end
        ? x
        : {
            ...x,
            end: now,
            updated: now,
            state: "unknown",
            reconciliationRequired: true,
          },
    );
  if (type === "agent.observed" && isObservation(p)) {
    if (p.kind === "api") {
      if (
        event.sessionId !== state.sessionId ||
        event.threadId !== state.threadId ||
        turnId !== state.turnId
      )
        return rows;
      return projectApiResponse(rows, event);
    }
    if (p.kind === "reporter")
      return turnId || event.itemId ? rows : projectReporter(state, p, event);
    const origin = p.origin;
    if (origin && turnId) return rows;
    const root = origin
      ? attemptKey(origin.runId, origin.stepId, origin.attempt)
      : turnId
        ? primary(turnId)
        : undefined;
    const owner = rows.find((x) => x.key === root);
    // A parent answering is not a terminal observation for a bound child.
    // After that boundary only reconcile an existing, uniquely pinned child.
    const knownChild =
      owner?.end &&
      !origin &&
      p.kind === "child" &&
      p.source === "native_subagent" &&
      rows.some(
        (x) =>
          x.root === root &&
          x.role === "child" &&
          x.source === "native_subagent" &&
          x.parentKey &&
          !x.end &&
          x.thread === p.nativeThread &&
          x.turn === p.nativeTurn &&
          x.parent === p.parent,
      );
    if (
      root &&
      (!owner ||
        (owner.end && !knownChild) ||
        (origin &&
          (owner.role !== "delegated" ||
            owner.api ||
            owner.thread !== origin.thread ||
            owner.turn !== origin.turn)))
    )
      return rows;
    const matches = rows.filter(
      (x) =>
        x.thread === p.nativeThread &&
        x.turn === p.nativeTurn &&
        (root ? x.root === root : x.role === "delegated" && !x.api),
    );
    if (matches.length > 1) return rows;
    const old = matches[0];
    if (old?.end) return rows;
    // SessionStream normally delivers events in sequence order. Keep the
    // projection safe when a caller replays or injects an observation out of
    // order as well; an older compaction or usage must not revive a stale
    // percentage after a newer observation has been committed.
    if (old?.observationSeq !== undefined && event.seq <= old.observationSeq)
      return rows;
    if (p.kind === "child") {
      if (
        !root ||
        !owner?.thread ||
        owner.api ||
        owner.thread === p.nativeThread
      )
        return rows;
      if (
        (old && (old.role !== "child" || old.parent !== p.parent)) ||
        p.parent === p.nativeThread
      )
        return rows;
      // Pin the unique live parent at the child's first committed event.
      // A later completion may arrive after that thread starts another turn.
      const parents = rows.filter(
        (x) => x.root === root && x.thread === p.parent && !x.end,
      );
      return put({
        ...old,
        key: `child:${JSON.stringify([root, p.nativeThread, p.nativeTurn])}`,
        firstSeq: old?.firstSeq ?? event.seq,
        observationSeq: event.seq,
        role: "child",
        source: old?.source ?? p.source ?? "legacy_unknown",
        root,
        thread: p.nativeThread,
        turn: p.nativeTurn,
        parent: p.parent,
        nativeReceipt:
          !origin && owner.nativeReceipt
            ? {
                start: old?.nativeReceipt?.start ?? event.seq,
                end: p.status === "running" ? undefined : event.seq,
              }
            : undefined,
        parentFirstSeq: old
          ? old.parentFirstSeq
          : parents.length === 1
            ? parents[0].firstSeq
            : undefined,
        parentKey: old
          ? old.parentKey
          : parents.length === 1
            ? parents[0].key
            : null,
        model: p.model ?? undefined,
        start: old?.start ?? now,
        updated: now,
        state: p.status,
        progress: p.progress ?? old?.progress,
        result: p.result ?? old?.result,
        end: p.status === "running" ? undefined : now,
      });
    }
    if (!old) return rows;
    // Corax sequence is the only ordering fact available at this layer. A
    // newer event may carry a lower cumulative total after compaction or an
    // upstream reset; accepting it keeps the projection aligned with the
    // latest event instead of silently retaining an older reading.
    return put({
      ...old,
      updated: now,
      observationSeq: event.seq,
      sampled: now,
      usage: p.kind === "usage" ? p.usage : undefined,
      lastTotal: p.kind === "usage" ? p.usage.total : old.lastTotal,
      compacted: p.kind === "compacted",
    });
  }
  if (type === "attempt.steering" && isSteeringReceipt(p)) {
    const old = rows.find(
      (x) => x.key === attemptKey(p.runId, p.stepId, p.attempt),
    );
    if (
      !old?.fact ||
      old.end ||
      old.state !== "running" ||
      !matchesSteering(old.fact, p) ||
      (p.status === "pending" ? !!old.steering : old.steering !== "pending")
    )
      return rows;
    return put({ ...old, steering: p.status, updated: now });
  }
  if (type !== "run.fact" || !isRunFact(p)) return state.instances;
  const plan = state.plans?.find(
    (v) =>
      v.revision.hash === p.hash &&
      v.revision.revisionId === p.revisionId &&
      v.review?.decision === "approved",
  )?.revision;
  if (!plan) return rows;
  const make = (id: string, n: number): Instance => ({
    key: attemptKey(p.runId, id, n),
    firstSeq: event.seq,
    root: attemptKey(p.runId, id, n),
    role: "delegated",
    start: now,
    updated: now,
    state: "waiting",
    fact: { ...p, stepId: id, attempt: n },
  });
  if (p.state === "started" && rows.some((x) => x.fact?.runId === p.runId))
    return rows;
  if (p.state === "started")
    return limitInstances([
      ...rows,
      ...plan.draft.steps.map((s) => make(s.stepId, 1)),
    ]);
  if (runEnded(p)) {
    const roots = new Set(
      rows.filter((x) => x.fact?.runId === p.runId).map((x) => x.key),
    );
    return rows.map((x) =>
      x.root && roots.has(x.root) && !x.end
        ? {
            ...x,
            end: now,
            updated: now,
            state: x.fact?.state === "started" ? "skipped" : "unknown",
          }
        : x,
    );
  }
  const step = plan.draft.steps.find((s) => s.stepId === p.stepId);
  if (
    !p.stepId ||
    !p.attempt ||
    !step ||
    (p.steer && !steerableStep(step, p.identity)) ||
    !inputsMatchStep(step, p)
  )
    return rows;
  const key = attemptKey(p.runId, p.stepId, p.attempt);
  const existing = rows.find((x) => x.key === key);
  if (
    existing?.end ||
    (p.state === "dispatch" && existing && existing.fact?.state !== "started")
  )
    return rows;
  const old = existing ?? make(p.stepId, p.attempt);
  if (p.state === "bound" && (old.turn || old.thread)) return rows;
  const status = stepState(p, old);
  const ended = [
    "completed",
    "retry",
    "failed",
    "cancelled",
    "unknown",
  ].includes(status);
  const executor = plan.executors?.find((x) => x.id === step.executorProfileId);
  const connection = recordedConnection(executor?.ref, p.model);
  const agent = remoteAgent(executor?.ref);
  if (
    p.steer &&
    p.identity === relayWorkerVersion &&
    (!executor ||
      executor.harness !== p.harness ||
      executor.version !== p.identity ||
      executor.model !== p.model ||
      agent !== "codex" ||
      !connection ||
      !old.dispatchIndex)
  )
    return rows;
  const next = put({
    ...old,
    ...(plan.worktree ? { worktree: plan.worktree } : {}),
    ...(p.state === "dispatch" &&
    executor &&
    executor.harness === p.harness &&
    executor.version === p.identity &&
    executor.model === p.model &&
    isProviderName(executor.provider) &&
    connection &&
    agent
      ? {
          recipient: {
            firstSeq: event.seq,
            source: "api" as const,
            stationName: executor.provider,
            agent,
            model: executor.model,
            connectionId: connection,
          },
        }
      : {}),
    role: p.harness === "checksum" ? "local" : "delegated",
    state: status,
    fact: p,
    files: p.file ? [...(old.files ?? []), p] : old.files,
    dispatchIndex: p.state === "dispatch" ? p.index : old.dispatchIndex,
    stopRequest: p.state === "stopping" ? p : old.stopRequest,
    inputs: p.inputs ?? old.inputs,
    readAt: p.inputs ? now : old.readAt,
    api: p.harness === "api",
    connectionId: attemptConnection(old, p, executor),
    ...(p.apiResponse &&
    old.api &&
    old.connectionId &&
    old.thread === p.apiResponse.callId &&
    old.model === p.model
      ? ({
          apiReceipt: {
            version: 1,
            kind: "api",
            responses: [p.apiResponse.receipt],
          },
          sampled: now,
        } as const)
      : {}),
    model: p.model,
    thread: p.nativeThread ?? p.callId ?? old.thread,
    turn: p.nativeTurn ?? old.turn,
    // Local checks have no bound event. Their waiting row predates dispatch.
    start:
      p.state === "bound" ||
      (p.harness === "checksum" && p.state === "dispatch")
        ? now
        : old.start,
    updated: now,
    end: ended ? now : undefined,
    output: p.state === "succeeded" ? p.detail : undefined,
  });
  return ended
    ? next.map((x) =>
        x.root === key && !x.end
          ? { ...x, end: now, updated: now, state: "unknown" }
          : x,
      )
    : next;
}
