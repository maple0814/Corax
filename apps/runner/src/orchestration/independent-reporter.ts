import {
  isReporterChoice,
  isWorkflowGraph,
  supports,
  type ModelOption,
  type PlanRevision,
  type ReporterChoice,
  type ReporterObservation,
  type WorkflowGraph,
} from "@corax/protocol";
import type { CodexAppServerPort } from "../codex/app-server.js";
import { codexProfile } from "../codex/profile.js";
import type { Session } from "./session-port.js";

export function reporterAvailable(
  codex: CodexAppServerPort,
  choice: ReporterChoice,
  models: readonly ModelOption[],
) {
  const profile = codexProfile(codex);
  return (
    isReporterChoice(choice) &&
    supports(profile, "reporter") &&
    profile.instanceId === choice.instanceId &&
    models.some((m) => m.id === choice.model)
  );
}

// Only enumerated outcomes and numbers may cross this boundary. In particular,
// step IDs, criteria, digests and error strings are not trusted input here.
function facts(graph: WorkflowGraph) {
  if (!isWorkflowGraph(graph)) throw new Error("reporter_unavailable");
  return {
    status: graph.status,
    steps: graph.nodes.map((n, i) => ({
      step: i + 1,
      status: n.state,
      retries: n.retries.length,
      evidence: n.evidence,
    })),
    artifacts: graph.artifacts.map((a) => ({
      step: graph.nodes.findIndex((n) => n.stepId === a.stepId) + 1,
      action: a.action,
      evidence: a.index,
    })),
  };
}

export async function independentReport(
  codex: CodexAppServerPort,
  session: Pick<Session, "threadId" | "nativeId" | "providerInstance">,
  plan: PlanRevision,
  graph: WorkflowGraph,
  signal: AbortSignal,
  observe: (binding: ReporterObservation) => void,
) {
  const choice = plan.policy?.reporter;
  if (!choice || plan.plannerRef || !codex.generateCandidate)
    throw new Error("reporter_unavailable");
  const main = `${choice.instanceId}:${session.nativeId ?? session.threadId}`;
  const sameInstance = () =>
    session.providerInstance === choice.instanceId &&
    main === plan.mainInstance &&
    main === `${choice.instanceId}:${session.nativeId ?? session.threadId}` &&
    codex.providerInstanceId === choice.instanceId;
  if (!sameInstance()) throw new Error("reporter_unavailable");
  const catalog = await codex.listModels();
  signal.throwIfAborted();
  if (!sameInstance() || !reporterAvailable(codex, choice, catalog))
    throw new Error("reporter_unavailable");
  const language = /\p{Script=Han}/u.test(plan.draft.summary)
    ? "Chinese"
    : "English";
  const prompt = `Review these workflow facts in ${language}. Do not use tools, delegate, or implement changes. Summarize observed outcomes, retries and remaining verification. No commands or tests ran; verification of bytes is not a test. Return ONLY JSON {"result":"needs_review","summary":"brief evidence and limitations, max 800 characters"}. Use evidence_only for a purely factual result. Data: ${JSON.stringify(facts(graph))}`;
  let bound = false;
  const result = await codex.generateCandidate(
    prompt,
    choice.model,
    signal,
    ({ nativeThread, nativeTurn }) => {
      signal.throwIfAborted();
      if (
        bound ||
        !sameInstance() ||
        nativeThread === session.threadId ||
        nativeThread === session.nativeId ||
        !reporterAvailable(codex, choice, catalog)
      )
        throw new Error("reporter_unavailable");
      observe({
        version: 1,
        kind: "reporter",
        phase: "bound",
        nativeThread,
        nativeTurn,
        model: choice.model,
        runId: graph.runId,
        revisionId: plan.revisionId,
        hash: plan.hash,
      });
      bound = true;
    },
  );
  signal.throwIfAborted();
  if (!bound || !sameInstance() || !reporterAvailable(codex, choice, catalog))
    throw new Error("reporter_unavailable");
  return result;
}
