import type { PlanView, WorkflowAssessment } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";

export type ReporterReference = { key: string; firstSeq: number };
export type ReporterTarget = ReporterReference | "unverified";

// The parent has already verified the terminal workflow and its opinion.
// A template assessment or a model name alone cannot identify a native turn.
export function reporterTarget(
  c: ConversationUiState,
  view: PlanView,
  assessment: WorkflowAssessment,
): ReporterTarget | undefined {
  const { revision } = view;
  const choice = revision.policy?.reporter;
  if (!choice) return;
  const { runId, revisionId, hash, model, result, summary } = assessment;
  const key = `reporter:${runId}`;
  const matches = c.instances?.filter(
    (r) => r.key === key || r.reporter?.runId === runId,
  );
  const row = matches?.length === 1 ? matches[0] : undefined;
  const bound = row?.reporter;
  if (
    !c.threadId ||
    revision.sessionId !== c.sessionId ||
    view.review?.decision !== "approved" ||
    c.plans?.filter((p) => p.revision.revisionId === revisionId).length !== 1 ||
    !row ||
    row.key !== key ||
    row.role !== "reporter" ||
    !row.end ||
    !row.firstSeq ||
    !Number.isSafeInteger(row.firstSeq) ||
    row.firstSeq < 1 ||
    !row.observationSeq ||
    row.observationSeq <= row.firstSeq ||
    row.reporterInstanceId !== choice.instanceId ||
    row.model !== model ||
    bound?.phase !== "bound" ||
    bound.model !== model ||
    bound.runId !== runId ||
    bound.revisionId !== revisionId ||
    bound.hash !== hash ||
    bound.nativeThread === c.threadId ||
    row.thread !== bound.nativeThread ||
    row.turn !== bound.nativeTurn ||
    row.reporterResult !== result ||
    row.output !== (summary ?? undefined) ||
    row.state !== (result === "unavailable" ? "unknown" : "completed")
  )
    return "unverified";
  return { key, firstSeq: row.firstSeq };
}
