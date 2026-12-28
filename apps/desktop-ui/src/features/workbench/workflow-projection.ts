import {
  runEnded,
  type PlanView,
  type RunFact,
  type WorkflowGraph,
} from "@corax/protocol";
import { consistentJournal } from "./run-journal.js";
import type { Instance } from "./agent-projection.js";
import { workflowAttempts } from "./workflow-attempts.js";

// Check the saved graph against the journal; never manufacture a replacement
// graph or infer a successful write from a matching file on disk.
function artifactsMatch(graph: WorkflowGraph, log: RunFact[]) {
  const receipts = new Map<string, RunFact>();
  for (const f of log) {
    if (!f.file || !f.stepId) continue;
    receipts.set(`${f.stepId}:${f.file}`, f);
  }
  if (receipts.size !== graph.artifacts.length) return false;
  for (const item of graph.artifacts) {
    const key = `${item.stepId}:${item.file}`;
    const f = receipts.get(key);
    if (
      !f ||
      f.index !== item.index ||
      f.sha256 !== item.sha256 ||
      f.state !== (item.action === "unconfirmed" ? "intent" : item.action)
    )
      return false;
    receipts.delete(key);
  }
  return true;
}
export function projectFlow(
  view: PlanView,
  facts: RunFact[],
  graph?: WorkflowGraph,
  instances: readonly Instance[] = [],
) {
  const r = view.revision;
  const log = facts.filter((f) => f.revisionId === r.revisionId);
  const tail = log.at(-1);
  const complete = !!tail && runEnded(tail);
  const final =
    graph &&
    graph.hash === r.hash &&
    graph.revisionId === r.revisionId &&
    graph.runId === tail?.runId &&
    graph.status === tail.state &&
    complete
      ? graph
      : undefined;
  const steps = r.draft.steps;
  const mismatched =
    final &&
    (final.nodes.length !== steps.length ||
      final.changes.length !== r.changes.length ||
      final.changes.some((change, i) => change !== r.changes[i]) ||
      !artifactsMatch(final, log) ||
      steps.some((step) => {
        const node = final.nodes.find((n) => n.stepId === step.stepId);
        const profile = r.executors?.find(
          (p) => p.id === step.executorProfileId,
        );
        const trace = log.filter((f) => f.stepId === step.stepId);
        const last = trace.at(-1);
        const retries = trace.filter((f) => f.state === "retry");
        const state = !last
          ? "skipped"
          : last.state === "succeeded" ||
              last.state === "failed" ||
              last.state === "cancelled"
            ? last.state
            : "interrupted";
        return (
          !node ||
          !profile ||
          node.title !== step.title ||
          node.description !== step.description ||
          node.model !== profile.model ||
          node.harness !== profile.harness ||
          node.error !==
            (state === "failed" ? (last?.detail ?? "step_failed") : null) ||
          (!last && node.ms !== 0) ||
          node.evidence !== (last?.index ?? 0) ||
          node.retries.length !== retries.length ||
          node.retries.some((ref, i) => ref !== retries[i].index) ||
          node.state !== state ||
          (final.status === "completed" && state !== "succeeded") ||
          node.dependsOn.length !== step.dependsOn.length ||
          node.dependsOn.some((id, i) => id !== step.dependsOn[i])
        );
      }));
  let incomplete =
    !consistentJournal(view, log) ||
    (complete && !final) ||
    (!!graph && !final) ||
    !!mismatched;
  const blocked = new Map<string, string[]>();
  // Propagate only committed failed/cancelled dependencies. A queued step or
  // a run-wide cancellation by itself does not establish a failed prerequisite.
  if (!incomplete) {
    for (const f of log)
      if (f.stepId && (f.state === "failed" || f.state === "cancelled"))
        blocked.set(f.stepId, [f.stepId]);
    // Draft order is for display. Resolve every prerequisite before merging
    // causes so a direct failure cannot hide one on a longer branch.
    const pending = new Set(steps);
    const resolved = new Set<string>();
    while (pending.size) {
      const count = pending.size;
      for (const s of pending) {
        if (!s.dependsOn.every((id) => resolved.has(id))) continue;
        pending.delete(s);
        resolved.add(s.stepId);
        if (!blocked.has(s.stepId)) {
          const causes = s.dependsOn.flatMap((id) => blocked.get(id) ?? []);
          if (causes.length) blocked.set(s.stepId, [...new Set(causes)]);
        }
      }
      if (pending.size === count) {
        incomplete = true;
        blocked.clear();
        break;
      }
    }
  }
  const phase = incomplete
    ? "incomplete"
    : final
      ? "final"
      : tail
        ? "live"
        : "expected";
  return {
    phase,
    final: incomplete ? undefined : final,
    terminalIndex: !incomplete && final ? tail?.index : undefined,
    nodes: r.draft.steps.map((step) => {
      const trace = log.filter((f) => f.stepId === step.stepId);
      const last = trace.at(-1);
      return {
        step,
        attempts: incomplete
          ? []
          : workflowAttempts(trace, instances, complete, tail),
        last,
        blockedBy: last ? [] : (blocked.get(step.stepId) ?? []),
        actual: incomplete
          ? undefined
          : final?.nodes.find((n) => n.stepId === step.stepId),
      };
    }),
  } as const;
}
