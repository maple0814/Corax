import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  isContextAudit,
  isPlanView,
  isRunFact,
  isWorkflowGraph,
  type CoraxEvent,
} from "@corax/protocol";
import type { Probe } from "./delegation-runner.js";
import { ColdFailure } from "./local-cold-contract.js";
import { type localColdProject, workflowSample } from "./local-cold-project.js";
import { workflowDraft, workflowPolicy } from "./workflow-cold-request.js";

const digest = (body: string) =>
  createHash("sha256").update(body).digest("hex");
const executor = {
  id: "checksum",
  provider: "local",
  model: "sha256",
  harness: "checksum",
  version: "1",
};
const relevant = (e: CoraxEvent) =>
  /^(approval|activity|plan|run|workflow)\./.test(e.type);

export function checkWorkflowTurn(events: CoraxEvent[], through: number) {
  const starts = events.filter((e) => e.type === "turn.starting");
  const audit = starts[0]?.payload.context;
  if (
    starts.length !== 1 ||
    !isContextAudit(audit) ||
    audit.historyThroughSeq !== through ||
    (through && events.some(relevant))
  )
    throw new ColdFailure("receipt");
}

export async function verifyWorkflow(
  probe: Probe,
  project: ReturnType<typeof localColdProject>,
  sessionId: string,
  model: string,
  turnId: string,
  replay: () => Promise<CoraxEvent[]>,
) {
  const before = await replay();
  const actions = before.filter(relevant);
  const plan = actions[0]?.payload;
  const native = before.find((e) => e.type === "turn.started")?.payload
    .nativeThread;
  if (
    actions.length !== 1 ||
    actions[0].type !== "plan.revised" ||
    actions[0].turnId !== turnId ||
    !isPlanView(plan) ||
    plan.review ||
    typeof native !== "string"
  )
    throw new ColdFailure("proposal");
  const r = plan.revision;
  if (
    r.sessionId !== sessionId ||
    r.workspace !== project.workspace ||
    r.author !== model ||
    r.parentId !== null ||
    r.plannerRef ||
    !r.mainInstance?.startsWith("codex:") ||
    !r.mainInstance.endsWith(`:${native}`) ||
    !isDeepStrictEqual(r.draft, workflowDraft) ||
    !isDeepStrictEqual(r.policy, workflowPolicy) ||
    !isDeepStrictEqual(r.executors, [executor])
  )
    throw new ColdFailure("proposal");
  const { revisionId, hash } = r;
  const scope = { sessionId, revisionId, hash };
  const run = { ...scope, type: "run.start" as const };
  await probe.command(run, "run_refused");
  assert.deepEqual(await replay(), before);
  project.check();
  await probe.command({ ...scope, type: "plan.review", decision: "approved" });
  const reviewed = await replay();
  assert.deepEqual(reviewed.slice(0, before.length), before);
  const decisions = reviewed.slice(before.length);
  const view = decisions[0]?.payload;
  if (
    decisions.length !== 1 ||
    decisions[0].type !== "plan.reviewed" ||
    !isPlanView(view) ||
    view.review?.decision !== "approved" ||
    view.review.actor !== "local_user" ||
    !isDeepStrictEqual(view.revision, r)
  )
    throw new ColdFailure("receipt");
  project.check();
  await probe.command(run);
  await probe.wait(
    () =>
      probe.events.some(
        (e) => e.type === "workflow.graph" || e.type === "workflow.unavailable",
      ),
    5000,
  );
  const log = await replay();
  assert.deepEqual(log.slice(0, reviewed.length), reviewed);
  const results = log.slice(reviewed.length).filter(relevant);
  assert.deepEqual(
    results.map((e) => e.type),
    [...Array<string>(5).fill("run.fact"), "workflow.graph"],
  );
  const receipt = results[5];
  const graph = receipt.payload;
  if (
    !isWorkflowGraph(graph) ||
    graph.revisionId !== revisionId ||
    graph.hash !== hash ||
    graph.status !== "completed" ||
    graph.nodes.length !== 1 ||
    graph.artifacts.length !== 1 ||
    graph.comparison
  )
    throw new ColdFailure("receipt");
  const { runId } = graph;
  const facts = results.slice(0, 5).map((e, i) => {
    const f = e.payload;
    if (
      !isRunFact(f) ||
      f.index !== i + 1 ||
      f.revisionId !== revisionId ||
      f.hash !== hash ||
      f.runId !== runId
    )
      throw new ColdFailure("receipt");
    return f;
  });
  assert.deepEqual(
    facts.map((f) => f.state),
    ["started", "dispatch", "verified", "succeeded", "completed"],
  );
  const sha256 = digest(workflowSample);
  assert.deepEqual(facts[1].inputs, [
    { file: "probe.txt", bytes: Buffer.byteLength(workflowSample), sha256 },
  ]);
  assert(
    facts[1].attempt === 1 &&
      facts[1].harness === executor.harness &&
      facts[1].model === executor.model,
  );
  assert(facts[2].sha256 === sha256 && facts[2].file === "probe.txt");
  assert.deepEqual(graph.artifacts, [
    {
      file: "probe.txt",
      sha256,
      action: "verified",
      stepId: "verify",
      index: facts[2].index,
    },
  ]);
  const node = graph.nodes[0];
  assert(
    node.state === "succeeded" &&
      node.stepId === "verify" &&
      !node.retries.length &&
      node.evidence === facts[3].index,
  );
  assert.equal(receipt.seq, results[4].seq + 1);
  const expected = {
    seq: receipt.seq,
    runId,
    revisionId,
    hash,
    status: graph.status,
    steps: [
      { step: 1, state: node.state, evidence: node.evidence, retries: 0 },
    ],
    artifacts: { created: 0, verified: 1, unconfirmed: 0 },
    tests: "not_recorded",
  };
  return {
    log,
    through: receipt.seq,
    digest: digest(JSON.stringify(expected)),
    answer: [runId, graph.status, node.evidence, 1].join(" "),
  };
}
