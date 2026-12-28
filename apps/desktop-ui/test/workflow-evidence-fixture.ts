import { defaultPolicy, type Implementation } from "@corax/protocol";
import { retryFixture } from "./workflow-retry-fixture.js";

export function evidenceFixture(uncertain = false) {
  const state = retryFixture(12, uncertain);
  const rev = state.plans![0].revision;
  const instanceId = `codex:${"1".repeat(32)}`;
  rev.policy = { ...defaultPolicy, reporter: { instanceId, model: "audit" } };
  rev.mainInstance = `${instanceId}:root`;
  const graph = state.workflows![0];
  state.assessments = [
    {
      runId: graph.runId,
      revisionId: rev.revisionId,
      hash: rev.hash,
      model: "audit",
      result: "needs_review",
      summary: "fixture-opinion",
    },
  ];
  const report: Implementation = {
    version: 1,
    id: "report",
    sessionId: rev.sessionId,
    basis: graph.runId,
    source: "workflow",
    createdAt: rev.createdAt,
    status: graph.status,
    retries: uncertain ? 0 : 1,
    changes: 0,
    tests: "unknown",
    gaps: [],
    files: [
      { path: "check.js", digest: "f".repeat(64), step: null, evidence: null },
    ],
    actions: [
      { file: 0, from: "entry", to: "check", line: 1, depth: 0, kind: "call" },
    ],
  };
  state.implementations = [report];
  return { state, graph, report, rev };
}
