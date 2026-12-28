import {
  consistentAttempts,
  runEnded,
  type PlanView,
  type RunFact,
} from "@corax/protocol";

// Accept prefixes as well as completed journals. A terminal event can arrive
// before its graph; neither the graph nor an observation can fill in a gap.
export function consistentJournal(view: PlanView, log: readonly RunFact[]) {
  if (!log.length) return true;
  const { revision: r, review } = view;
  if (
    !r.executors ||
    review?.decision !== "approved" ||
    review.sessionId !== r.sessionId ||
    review.revisionId !== r.revisionId ||
    review.hash !== r.hash ||
    review.workspace !== r.workspace ||
    log[0].state !== "started"
  )
    return false;
  const succeeded = new Set<string>();
  const receipts = new Map<string, Set<string>>();
  for (const [i, f] of log.entries()) {
    if (
      f.index !== i + 1 ||
      f.hash !== r.hash ||
      f.revisionId !== r.revisionId ||
      f.runId !== log[0].runId
    )
      return false;
    if (!f.stepId) {
      if (i && (i !== log.length - 1 || !runEnded(f))) return false;
      if (f.state === "completed" && succeeded.size !== r.draft.steps.length)
        return false;
      continue;
    }
    const step = r.draft.steps.find((s) => s.stepId === f.stepId);
    const profile = r.executors.find((p) => p.id === step?.executorProfileId);
    if (
      !step ||
      !profile ||
      profile.harness !== f.harness ||
      profile.model !== f.model ||
      (f.state !== "created" && profile.version !== (f.identity ?? "unknown"))
    )
      return false;
    if (
      f.file &&
      (!step.workspaceScope.includes(f.file) ||
        (f.state === "verified"
          ? f.harness !== "checksum" ||
            !step.allowedCapabilities.includes("read") ||
            step.expectedArtifacts.includes(f.file)
          : !step.allowedCapabilities.includes("create") ||
            !step.expectedArtifacts.includes(f.file)))
    )
      return false;
    if (f.file && (f.state === "verified" || f.state === "created")) {
      const files = receipts.get(f.stepId) ?? new Set<string>();
      files.add(f.file);
      receipts.set(f.stepId, files);
    }
    if (f.state === "succeeded") {
      const files = receipts.get(f.stepId);
      const required =
        f.harness === "checksum" ? step.workspaceScope : step.expectedArtifacts;
      if (required.some((path) => !files?.has(path))) return false;
      succeeded.add(f.stepId);
    }
  }
  return consistentAttempts(r.draft.steps, log);
}
