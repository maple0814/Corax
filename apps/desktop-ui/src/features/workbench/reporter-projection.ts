import {
  expectsAssessment,
  type CoraxEvent,
  type ReporterObservation,
  type WorkflowAssessment,
} from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import type { Instance } from "./agent-projection.js";
import { limitInstances } from "./instance-retention.js";
import { revisionEvidence } from "./workflow-evidence.js";
import { projectFlow } from "./workflow-projection.js";

function reviewedRun(
  state: ConversationUiState,
  p: ReporterObservation | WorkflowAssessment,
) {
  if (state.assessments?.some((a) => a.runId === p.runId)) return;
  const plan = state.plans?.find(
    (v) =>
      v.revision.sessionId === state.sessionId &&
      v.revision.revisionId === p.revisionId &&
      v.revision.hash === p.hash,
  );
  if (plan?.review?.decision !== "approved") return;
  const { facts, graph } = revisionEvidence(state, plan);
  if (
    graph?.runId === p.runId &&
    expectsAssessment(plan.revision.policy, graph) &&
    projectFlow(plan, facts, graph).final
  )
    return plan.revision;
}

export function acceptsAssessment(
  state: ConversationUiState,
  p: WorkflowAssessment,
) {
  const plan = reviewedRun(state, p);
  if (!plan) return false;
  const choice = plan.policy?.reporter;
  if (!choice) return plan.author === p.model;
  if (choice.model !== p.model) return false;
  const row = state.instances?.find((x) => x.reporter?.runId === p.runId);
  // A missing model or catalog can fail before a native turn exists.
  return row
    ? !row.end &&
        row.model === p.model &&
        row.reporter?.hash === p.hash &&
        row.reporter.revisionId === p.revisionId
    : p.result === "unavailable";
}

export function projectReporter(
  state: ConversationUiState,
  p: ReporterObservation | WorkflowAssessment,
  { occurredAt: now, seq }: Pick<CoraxEvent, "occurredAt" | "seq">,
): Instance[] {
  const rows = state.instances ?? [];
  const key = `reporter:${p.runId}`;
  const old = rows.find((r) => r.key === key);
  if ("phase" in p && p.phase === "bound") {
    const plan = reviewedRun(state, p);
    if (
      old ||
      plan?.policy?.reporter?.model !== p.model ||
      p.nativeThread === state.threadId ||
      plan.mainInstance ===
        `${plan.policy.reporter.instanceId}:${p.nativeThread}` ||
      rows.some((r) => r.thread === p.nativeThread)
    )
      return rows;
    const row: Instance = {
      key,
      firstSeq: seq,
      observationSeq: seq,
      role: "reporter",
      state: "running",
      reporter: p,
      reporterInstanceId: plan.policy.reporter.instanceId,
      thread: p.nativeThread,
      turn: p.nativeTurn,
      model: p.model,
      start: now,
      updated: now,
    };
    return limitInstances([...rows, row]);
  }
  if (
    !old?.reporter ||
    old.end ||
    old.reporter.revisionId !== p.revisionId ||
    old.reporter.hash !== p.hash ||
    old.model !== p.model
  )
    return rows;
  if (old.observationSeq !== undefined && seq <= old.observationSeq)
    return rows;
  const update = (patch: Partial<Instance>) =>
    rows.map((x) =>
      x === old ? { ...x, updated: now, observationSeq: seq, ...patch } : x,
    );
  if (!("phase" in p))
    return update({
      end: now,
      reporterResult: p.result,
      state: p.result === "unavailable" ? "unknown" : "completed",
      output: p.summary ?? undefined,
    });
  if (old.thread !== p.nativeThread || old.turn !== p.nativeTurn) return rows;
  if (p.phase === "detached") return update({ end: now, state: "unknown" });
  if (p.phase === "compacted")
    return update({ sampled: now, compacted: true, usage: undefined });
  // Reporter usage follows the same event ordering contract as ordinary
  // observations. Cumulative totals may reset; Corax seq is the only local
  // freshness fact, so a newer usage event must replace the older reading.
  if (p.phase !== "usage") return rows;
  return update({
    sampled: now,
    compacted: false,
    usage: p.usage,
    lastTotal: p.usage.total,
  });
}
