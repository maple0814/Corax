import { runEnded, type CoraxEvent, type RunFact } from "@corax/protocol";
import type { ConversationUiState } from "../../app/conversation-state.js";
import { projectAgents } from "./agent-projection.js";
import { consistentJournal } from "./run-journal.js";

const factLimit = 4096;
function sameRun(a: RunFact, b: RunFact) {
  return (
    a.runId === b.runId && a.revisionId === b.revisionId && a.hash === b.hash
  );
}

export function projectRun(
  c: ConversationUiState,
  event: CoraxEvent,
  fact: RunFact,
): ConversationUiState {
  const { activeRun: active, runGaps = [] } = c;
  const { revisionId, runId } = fact;
  const view = c.plans?.at(-1);
  const facts = [...(c.facts ?? []), fact].slice(-factLimit);
  const matches = active && sameRun(active, fact);
  const collides = (x: { revisionId: string; runId: string }) =>
    x.revisionId === revisionId || x.runId === runId;
  if (
    view &&
    view.revision.sessionId === c.sessionId &&
    view.revision.revisionId === revisionId &&
    !runGaps.includes(revisionId) &&
    (active
      ? matches && fact.index === active.index + 1
      : fact.state === "started") &&
    !c.workflows?.some(collides) &&
    !c.workflowIssues?.some(collides) &&
    !c.facts?.some((f) => f.runId === runId && f.revisionId !== revisionId) &&
    consistentJournal(
      view,
      facts.filter((f) => f.revisionId === revisionId),
    )
  ) {
    // The Runner compares against the last graph committed before the start,
    // not the graph preceding the terminal event during recovery.
    const previous = fact.state === "started" ? c.workflows?.at(-1) : undefined;
    return {
      ...c,
      facts,
      ...(previous
        ? {
            comparisonBases: [
              ...(c.comparisonBases ?? []),
              {
                runId,
                revisionId,
                previous: {
                  runId: previous.runId,
                  revisionId: previous.revisionId,
                  hash: previous.hash,
                },
              },
            ].slice(-16),
          }
        : {}),
      activeRun: runEnded(fact) ? undefined : fact,
      instances: projectAgents(c, event),
    };
  }

  // Preserve the conflicting record for the workflow and its raw event log.
  // A later approval must not retroactively make an earlier start credible.
  const gaps = new Set(runGaps);
  gaps.add(revisionId);
  let instances = c.instances;
  if (active && collides(active)) {
    gaps.add(active.revisionId);
    const roots = new Set(
      instances
        ?.filter((x) => x.fact && sameRun(x.fact, active))
        .map((x) => x.key),
    );
    instances = instances?.map((x) =>
      !x.end && x.root && roots.has(x.root)
        ? {
            ...x,
            state: "unknown",
            updated: event.occurredAt,
            end: event.occurredAt,
          }
        : x,
    );
  }
  return {
    ...c,
    facts,
    instances,
    runGaps: [...gaps].slice(-factLimit),
    // Failure, interruption or cancellation can occur at any step. Success
    // always requires the full journal, even for a matching run and index.
    activeRun:
      matches &&
      runEnded(fact) &&
      fact.state !== "completed" &&
      fact.index > active.index
        ? undefined
        : active,
  };
}
