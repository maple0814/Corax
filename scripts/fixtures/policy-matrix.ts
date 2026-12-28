import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import {
  defaultPolicy,
  isPlanView,
  isRunFact,
  isWorkflowGraph,
  orchestrationModes,
  participationModes,
  type AgentPolicy,
  type CoraxEvent,
  type RunFact,
} from "@corax/protocol";
import { ApprovedFiles } from "../../apps/runner/src/workspace/approved-files.js";
import { digest } from "../../apps/runner/src/domain/plan/admission.js";
import { scenario } from "./matrix-scenario.js";
import { observe, type MatrixPort } from "./matrix-native.js";
import { checkMatrixResult, marker, markerDigest } from "./matrix-project.js";
import { withDelegationRunner, type Probe } from "./delegation-runner.js";

let phase = "arguments";

const safeDetails = new Set([
  "cancelled",
  "executor_codex_auth",
  "executor_codex_connection",
  "executor_codex_internal",
  "executor_codex_limit",
  "executor_codex_overloaded",
  "executor_codex_request",
  "executor_codex_stream_lost",
  "executor_codex_stream_open",
  "executor_empty",
  "executor_failed",
  "executor_interrupted",
  "executor_policy",
  "executor_start",
  "executor_tool",
  "executor_unknown",
  "input_changed",
  "input_limit",
  "invalid_input",
  "invalid_output",
  "provider_rejected",
  "retry_requested",
  "stale_review",
  "step_failed",
  "stop_requested",
  "target_exists",
  "timeout",
  "verification_failed",
  "workspace_changed",
]);

const safeDetail = (value: unknown) =>
  typeof value === "string" && safeDetails.has(value) ? value : undefined;

export function matrixFailureFact(fact: RunFact | undefined) {
  if (!fact) return undefined;
  const detail = safeDetail(fact.detail);
  return detail ? { state: fact.state, detail } : { state: fact.state };
}

async function verifyReplay(
  { events, command }: Probe,
  sessionId: string,
  threadId: string,
) {
  const { sessions } = await command({ type: "session.list" });
  assert(
    sessions?.length === 1 &&
      sessions[0].id === sessionId &&
      sessions[0].threadId === threadId,
  );
  const replay: CoraxEvent[] = [];
  let lastSeq = 0;
  for (let i = 0; i < 16; i++) {
    const page = await command({ type: "session.replay", sessionId, lastSeq });
    assert(page.events && page.nextSeq !== undefined && page.nextSeq > lastSeq);
    replay.push(...page.events);
    lastSeq = page.nextSeq;
    if (page.replayComplete) break;
    assert(i < 15);
  }
  assert(
    replay.every((e) => e.sessionId === sessionId && e.threadId === threadId),
  );
  assert.deepEqual(replay, events);
}

export function matrixCell(policy: AgentPolicy, create: boolean) {
  const test = scenario(policy, create);
  const { model } = test;
  phase = "startup";
  return async (probe: Probe, codex: MatrixPort, workspace: string) => {
    const files = new ApprovedFiles(workspace);
    const { events, command, wait } = probe;
    const ofType = (type: CoraxEvent["type"]) =>
      events.filter((e) => e.type === type);
    phase = "workspace_entries";
    assert.deepEqual(readdirSync(workspace), [".corax"]);
    phase = "policy_set";
    await command({ type: "policy.set", policy });
    phase = "policy_readback";
    assert.deepEqual((await command({ type: "policy.get" })).policy, policy);
    phase = "model_catalog";
    const catalog = await command({ type: "models.list" });
    const option = catalog.models?.find((candidate) => candidate.id === model);
    assert(option);
    const effort = option.defaultEffort ?? option.efforts[0];
    assert(!option.efforts.length || effort);
    const selection = {
      id: model,
      ...(effort ? { effort } : {}),
    };
    phase = "session_create";
    const { sessionId, threadId } = await command({ type: "session.create" });
    assert(sessionId && threadId);
    const native = observe(codex, threadId, test);
    const fault = () =>
      native.reason() ??
      events.find((e) =>
        /^(approval|activity)\.|^turn\.(failed|interrupted)$|^plan\.invalid$|^workflow\.unavailable$|^runner\.(error|exited)$/.test(
          e.type,
        ),
      )?.type;
    const bad = () => !!fault();
    try {
      const turns: string[][] = [];
      for (const [i, text] of [test.ordinary, test.planning].entries()) {
        phase = i ? "proposal" : "ordinary";
        const { turnId } = await command({
          type: "turn.send",
          sessionId,
          text,
          selection,
        });
        assert(turnId && !turns.some(([, id]) => id === turnId));
        if (!i) {
          phase = "carrier_model";
          assert(codex.threadModel(threadId) === model);
        }
        turns.push([threadId, turnId]);
        await wait(
          () =>
            bad() || ofType("turn.completed").some((e) => e.turnId === turnId),
          125000,
        );
        assert(!bad());
        const starts = ofType("turn.started").filter(
          (e) => e.turnId === turnId,
        );
        assert(
          starts.length === 1 && starts[0].payload.nativeThread === threadId,
        );
        assert.equal(ofType("turn.completed").length, i + 1);
        assert.deepEqual(readdirSync(workspace), [".corax"]);
        if (!i) {
          assert(!events.some((e) => /^(plan|run|workflow)\./.test(e.type)));
          assert.equal(
            ofType("message.delta")
              .map((e) => e.payload.delta)
              .join("")
              .trim(),
            "READY",
          );
          assert.equal(native.count(), 1);
        }
      }
      phase = "revision";
      const proposals = ofType("plan.revised");
      assert(
        proposals.length === 1 &&
          isPlanView(proposals[0].payload) &&
          !proposals[0].payload.review,
      );
      const { revision: r } = proposals[0].payload;
      phase = "revision_policy";
      assert.deepEqual(r.policy, policy);
      phase = "revision_draft";
      // Only known schema keys may reach diagnostics. Never log model values.
      if (!isDeepStrictEqual(r.draft, test.draft)) {
        const expected = test.draft.steps[0];
        const changed = (
          Object.keys(expected) as (keyof typeof expected)[]
        ).filter(
          (key) => !isDeepStrictEqual(expected[key], r.draft.steps[0]?.[key]),
        );
        console.error("fixed draft mismatch", {
          summary: test.draft.summary !== r.draft.summary,
          risks: r.draft.risks.length,
          steps: r.draft.steps.length,
          changed,
        });
      }
      assert.deepEqual(r.draft, test.draft);
      phase = "revision_identity";
      assert(
        r.sessionId === sessionId &&
          r.workspace === workspace &&
          r.parentId === null &&
          !r.plannerRef &&
          r.author === model &&
          r.mainInstance === `${codex.providerInstanceId}:${threadId}`,
      );
      phase = "revision_executor";
      const executor = r.executors?.[0];
      assert(
        r.executors?.length === 1 &&
          executor?.id === test.draft.steps[0].executorProfileId &&
          !executor.ref &&
          executor.model === model &&
          executor.version === "0.177.4" &&
          executor.harness === "codex",
      );
      if (create)
        assert.equal(executor.provider, test.main ? "codex" : "sunhub");
      const scope = { sessionId, hash: r.hash, revisionId: r.revisionId };
      const start = { type: "run.start" as const, ...scope };
      if (!test.automatic) {
        phase = "unapproved";
        await command(start, "run_refused");
        assert(
          !ofType("plan.reviewed").length &&
            !ofType("run.fact").length &&
            native.count() === 2 &&
            !bad(),
        );
        assert.deepEqual(readdirSync(workspace), [".corax"]);
        phase = "review";
        await command({ type: "plan.review", ...scope, decision: "approved" });
        const reviewed = ofType("plan.reviewed")[0]?.payload;
        assert(
          ofType("plan.reviewed").length === 1 &&
            isPlanView(reviewed) &&
            reviewed.review?.actor === "local_user" &&
            reviewed.review.decision === "approved" &&
            !ofType("run.fact").length &&
            native.count() === 2 &&
            !bad(),
        );
        assert.deepEqual(reviewed.revision, r);
        const approval = reviewed.review;
        const { hash, ...revision } = r;
        assert(
          approval.hash === hash &&
            approval.sessionId === sessionId &&
            approval.workspace === workspace &&
            approval.revisionId === r.revisionId &&
            digest({ revision, bindings: approval.bindings }) === hash,
        );
        files.check();
        assert.deepEqual(readdirSync(workspace), [".corax"]);
        native.allowReviewedStep();
        await command(start);
      }
      phase = "execution";
      await wait(() => bad() || ofType("workflow.graph").length > 0, 135000);
      assert(!bad());
      const reviews = ofType("plan.reviewed");
      assert(reviews.length === 1 && isPlanView(reviews[0].payload));
      const { review, revision } = reviews[0].payload;
      assert.deepEqual(revision, r);
      assert(
        review?.decision === "approved" &&
          review.actor === (test.automatic ? "policy_auto" : "local_user"),
      );
      const facts = ofType("run.fact").map((e) => {
        assert(
          isRunFact(e.payload) &&
            e.seq > reviews[0].seq &&
            reviews[0].seq > proposals[0].seq,
        );
        return e.payload;
      });
      assert.deepEqual(
        facts.map((f) => f.state),
        [
          "started",
          "dispatch",
          "bound",
          ...(create ? ["intent", "created"] : []),
          "succeeded",
          "completed",
        ],
      );
      const [first, dispatch, bound] = facts;
      const result = facts.at(-2)!;
      assert(
        facts.every(
          (f, i) =>
            f.index === i + 1 &&
            f.runId === first.runId &&
            f.hash === r.hash &&
            f.revisionId === r.revisionId,
        ),
      );
      assert(
        facts
          .slice(1, -1)
          .every(
            (f) =>
              f.stepId === "s1" &&
              f.attempt === 1 &&
              f.model === model &&
              f.harness === "codex" &&
              (f.state === "created" || f.identity === "0.177.4"),
          ),
      );
      assert.deepEqual(dispatch.inputs, []);
      assert.equal(result.detail, test.draft.steps[0].title);
      phase = "identity";
      assert(
        bound.nativeThread &&
          bound.nativeTurn &&
          !turns.some(([, id]) => id === bound.nativeTurn),
      );
      assert.equal(bound.nativeThread === threadId, test.main);
      turns.push([bound.nativeThread, bound.nativeTurn]);
      const graphs = ofType("workflow.graph");
      assert(graphs.length === 1 && isWorkflowGraph(graphs[0].payload));
      const graph = graphs[0].payload;
      assert(
        graph.status === "completed" &&
          graph.runId === first.runId &&
          graph.hash === r.hash &&
          graph.nodes.length === 1 &&
          graph.revisionId === r.revisionId &&
          graph.nodes[0].stepId === "s1" &&
          graph.nodes[0].state === "succeeded" &&
          graph.nodes[0].evidence === result.index &&
          graph.nodes[0].model === model &&
          graph.nodes[0].harness === "codex",
      );
      phase = "artifacts";
      if (create) {
        const [, , , intent, created] = facts;
        assert(
          [intent, created].every(
            (f) => f.file === marker.path && f.sha256 === markerDigest,
          ),
        );
        assert.deepEqual(graph.artifacts, [
          {
            action: "created",
            file: marker.path,
            sha256: markerDigest,
            stepId: "s1",
            index: created.index,
          },
        ]);
        const receipt = checkMatrixResult(files, events);
        const count = events.length;
        phase = "repeat";
        await command(start, "run_refused");
        assert.equal(events.length, count);
        assert.deepEqual(checkMatrixResult(files, events), receipt);
      } else assert(!graph.artifacts.length);
      phase = "replay";
      await verifyReplay(probe, sessionId, threadId);
      assert(
        !bad() &&
          native.count() === 3 &&
          ofType("message.delta").every((e) => e.turnId === turns[0][1]),
      );
      assert.deepEqual(native.started, turns);
      assert.deepEqual(native.completed, turns);
      if (!create) assert.deepEqual(readdirSync(workspace), [".corax"]);
      console.log(
        `ordinary=main planner=main review=${review.actor} executor=${executor.id} turns=3 events=${events.length} replay=matched files=${create ? 1 : 0}`,
      );
      phase = "cleanup";
    } catch (error) {
      const payload = ofType("run.fact").at(-1)?.payload;
      const lastFact = isRunFact(payload)
        ? matrixFailureFact(payload)
        : undefined;
      console.error("before shutdown:", {
        phase,
        fault: fault() ?? "none_observed",
        sent: native.count(),
        started: native.started.length,
        completed: native.completed.length,
        deltas: ofType("message.delta").length,
        revisions: ofType("plan.revised").length,
        reviews: ofType("plan.reviewed").length,
        facts: ofType("run.fact").length,
        ...(lastFact ? { lastFact } : {}),
      });
      throw error;
    } finally {
      native.stop();
    }
  };
}

async function main(create: boolean) {
  const cells = orchestrationModes.flatMap((mode) =>
    participationModes.map((participation) => ({
      ...defaultPolicy,
      mode,
      participation,
      report: "manual" as const,
      parallel: 1,
    })),
  );
  const names = cells.map((p) => `${p.mode}/${p.participation}`);
  const args = process.argv.slice(2);
  const chosen = args.length === 1 && args[0] === "--all" ? names : args;
  assert(
    process.platform === "darwin" &&
      chosen.length &&
      new Set(chosen).size === chosen.length &&
      chosen.every((s) => names.includes(s)),
  );
  for (const name of chosen) {
    console.log(name);
    await withDelegationRunner(
      matrixCell(cells[names.indexOf(name)], create),
      create ? "reviewed-marker" : undefined,
    );
  }
}
export function runMatrix(create: boolean) {
  main(create).catch(() => {
    console.error("policy matrix failed:", phase);
    process.exitCode = 1;
  });
}
