import assert from "node:assert/strict";
import type { RunFact, WorkflowGraph } from "@corax/protocol";
import { outputs, proposal } from "./paired-api.js";

// Verify the stored attempts independently of the WebView and the prompt preview.
export function verifyPairedFacts(
  facts: RunFact[],
  graph: WorkflowGraph,
  retry: boolean,
) {
  const bound = facts.filter((f) => f.state === "bound");
  assert.equal(facts.length, retry ? 16 : 12);
  assert.equal(facts[0].state, "started");
  assert.equal(facts.at(-1)?.state, "completed");
  assert(
    facts.every(
      (f) => f.runId === graph.runId && f.revisionId === graph.revisionId,
    ),
  );
  assert(bound.every((f) => f.callId));
  assert.equal(new Set(bound.map((f) => f.callId)).size, retry ? 3 : 2);
  assert.equal(facts.filter((f) => f.apiResponse).length, 2);
  for (const [i, output] of outputs.entries()) {
    const step = proposal.steps[i].stepId,
      repeated = retry && step === "guard";
    const attempts = facts.filter((f) => f.stepId === step);
    const prior = repeated ? attempts.slice(0, 4) : [];
    const success = attempts.slice(prior.length);
    if (repeated) {
      assert.deepEqual(
        prior.map((f) => f.state),
        ["dispatch", "bound", "stopping", "retry"],
      );
      assert.equal(prior[2].detail, "retry_requested");
      assert(
        prior.every(
          (f) =>
            f.attempt === 1 &&
            !f.apiResponse &&
            !f.file &&
            !f.sha256 &&
            f.identity === success[0]?.identity,
        ),
      );
    }
    assert.deepEqual(
      success.map((f) => f.state),
      ["dispatch", "bound", "intent", "created", "succeeded"],
    );
    assert(success.every((f) => f.attempt === (repeated ? 2 : 1)));
    const [, call, intent, created, result] = success;
    const node = graph.nodes.find((n) => n.stepId === step);
    assert(
      node && node.state === "succeeded" && node.evidence === result.index,
    );
    assert.deepEqual(node.retries, repeated ? [prior[3].index] : []);
    assert.equal(intent.file, output.path);
    assert.equal(created.file, output.path);
    assert.equal(intent.sha256, created.sha256);
    assert(
      graph.artifacts.some(
        (a) =>
          a.action === "created" &&
          a.stepId === step &&
          a.file === output.path &&
          a.index === created.index &&
          a.sha256 === created.sha256,
      ),
    );
    const n = i + 1;
    assert.deepEqual(result.apiResponse, {
      callId: call.callId,
      receipt: {
        model: `returned-${n}`,
        usage: { input: 100 + n, output: 2 * n, total: 100 + 3 * n },
      },
    });
  }
}
