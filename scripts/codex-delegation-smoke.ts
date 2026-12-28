import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import type { DelegationSnapshot } from "./fixtures/delegation-history.js";
import {
  defaultPolicy,
  isSteeringReceipt,
  matchesSteering,
  isObservation,
  isPlanView,
  isRunFact,
  isWorkflowAssessment,
  isWorkflowGraph,
  record,
  type CoraxEvent,
  type PlanDraft,
} from "@corax/protocol";
import { withDelegationRunner } from "./fixtures/delegation-runner.js";
import { delegationObserver } from "./fixtures/delegation-observer.js";
import {
  askAboutRetry,
  firstAttempt,
  retryWorker,
} from "./fixtures/delegation-intervention.js";
import type { CodexNotification } from "../apps/runner/src/codex/app-server.js";

const basePolicy = {
  ...defaultPolicy,
  mode: "manual",
  participation: "adaptive",
  report: "manual",
  parallel: 2,
} as const;
const fixedDraft: PlanDraft = {
  summary: "Two independent read-only markers",
  risks: [],
  steps: ["main", "codex"].map((executorProfileId, i) => {
    const marker = i ? "BETA" : "ALPHA";
    return {
      stepId: `s${i + 1}`,
      title: marker,
      description: `Return exactly ${marker} as the summary. No tools or files.`,
      dependsOn: [],
      executorProfileId,
      allowedCapabilities: ["read"],
      workspaceScope: [],
      acceptanceCriteria: [`Summary equals ${marker}`],
      timeout: 120,
      retryPolicy: { maxRetries: 0 },
      expectedArtifacts: [],
    };
  }),
};
let phase = "startup";
async function main() {
  const steering = process.argv.length === 3 && process.argv[2] === "--steer";
  const reporting =
    process.argv.length === 3 && process.argv[2] === "--reporter";
  const follow = process.argv[2] === "--snapshot-followup";
  const retry = process.argv[2] === "--snapshot-retry" || follow;
  const capture =
    process.argv.length === 4 &&
    (process.argv[2] === "--snapshot" || retry) &&
    process.send;
  const snapshot: DelegationSnapshot | undefined = capture
    ? { instanceId: process.argv[3] }
    : undefined;
  assert(process.argv.length === 2 || reporting || capture || steering);
  const observer = capture ? delegationObserver(retry) : undefined;
  const draft = structuredClone(fixedDraft);
  if (retry) draft.steps[1].retryPolicy.maxRetries = 1;
  await withDelegationRunner(
    async ({ events, command, wait }, codex, workspace) => {
      let unexpected = false;
      let steers = 0;
      if (steering)
        codex.on("requestMethod", ({ method }: { method: string }) => {
          if (method === "turn/steer") steers++;
        });
      if (retry && observer) {
        const interrupt = codex.interruptTurn.bind(codex);
        codex.interruptTurn = async (thread, turn) => {
          if (!observer.onInterrupt(thread, turn)) {
            unexpected = true;
            throw new Error("unexpected_interrupt");
          }
          return interrupt(thread, turn);
        };
      }
      const reviewer = "sunhub/gpt-6.2-astra";
      const policy = reporting
        ? {
            ...basePolicy,
            report: "workflow" as const,
            reporter: { instanceId: codex.providerInstanceId, model: reviewer },
          }
        : basePolicy;
      const reports: { nativeThread: string; nativeTurn: string }[] = [];
      let requests = 0;
      if (reporting) {
        const generate = codex.generateCandidate.bind(codex);
        codex.generateCandidate = async (text, model, signal, bound) => {
          if (model !== reviewer) {
            assert(model === "sunhub/gpt-6.3-astra" && bound);
            return generate(text, model, signal, bound);
          }
          assert(++requests === 1 && !unexpected);
          assert(
            !text.includes(workspace) &&
              !/ALPHA|BETA|independent read-only markers|privateGoal/i.test(
                text,
              ),
          );
          const input = JSON.parse(text.split(" Data: ").at(-1)!);
          assert(
            input.status === "completed" &&
              input.steps.length === 2 &&
              !input.artifacts.length,
          );
          return generate(text, model, signal, (id) => {
            reports.push(id);
            bound?.(id);
          });
        };
      }
      const check = ({ method, params }: CodexNotification) => {
        const item = params.item;
        if (
          (method === "item/started" || method === "item/completed") &&
          (!record(item) ||
            !["userMessage", "agentMessage", "reasoning", "plan"].some(
              (x) => x === item.type,
            ))
        )
          unexpected = true;
      };
      codex.on("notification", check);
      if (observer)
        codex.on("notification", (n: CodexNotification) => {
          if (!observer.observe(n)) unexpected = true;
        });
      codex.on("request", () => {
        unexpected = true;
      });
      phase = "create";
      assert.deepEqual(readdirSync(workspace), [".corax"]);
      await command({ type: "policy.set", policy });
      const { sessionId, threadId } = await command({ type: "session.create" });
      assert(sessionId && threadId);
      const model = codex.threadModel(threadId);
      assert(model);
      if (reporting) assert.equal(model, "sunhub/gpt-6.3-astra");
      phase = "proposal";
      const { turnId } = await command({
        type: "turn.send",
        sessionId,
        text: `/corax orchestrate Return this exact proposed JSON object unchanged, with all strings and fields as given. Do not use tools, access files or perform the steps. The main and codex profiles must each get one step. ${JSON.stringify(draft)}`,
      });
      assert(turnId);
      await wait(
        () =>
          unexpected ||
          events.some((e) =>
            [
              "turn.completed",
              "turn.failed",
              "turn.interrupted",
              "plan.invalid",
              "approval.requested",
            ].includes(e.type),
          ),
        125000,
      );
      assert(
        !unexpected &&
          events.some(
            (e) => e.type === "turn.completed" && e.turnId === turnId,
          ),
      );
      phase = "proposal_match";
      const plans = events.filter((e) => e.type === "plan.revised");
      assert(
        plans.length === 1 &&
          isPlanView(plans[0].payload) &&
          !plans[0].payload.review,
      );
      const { revision: r } = plans[0].payload;
      assert.deepEqual(r.draft, draft);
      assert.deepEqual(r.policy, policy);
      assert(
        r.sessionId === sessionId &&
          r.workspace === workspace &&
          r.parentId === null &&
          !r.plannerRef &&
          r.author === model &&
          r.mainInstance?.endsWith(`:${threadId}`),
      );
      assert(
        r.executors?.length === 2 &&
          r.executors.every(
            (e) =>
              e.model === model &&
              e.version === "0.177.4" &&
              e.harness === "codex" &&
              !e.ref,
          ),
      );
      assert(
        !events.some((e) =>
          ["run.fact", "plan.reviewed", "approval.requested"].includes(e.type),
        ),
      );
      assert.deepEqual(readdirSync(workspace), [".corax"]);
      console.log(
        "proposal: exact, read-only, two steps, no files, no early dispatch, worker retry limit:",
        draft.steps[1].retryPolicy.maxRetries,
      );
      phase = "review";
      const scope = { sessionId, hash: r.hash, revisionId: r.revisionId };
      await command({ ...scope, type: "plan.review", decision: "approved" });
      const approved = events.filter((e) => e.type === "plan.reviewed");
      assert(
        approved.length === 1 &&
          isPlanView(approved[0].payload) &&
          approved[0].payload.review?.decision === "approved" &&
          approved[0].payload.review.hash === r.hash,
      );
      phase = "dispatch";
      await command({ ...scope, type: "run.start" });
      if (steering) {
        phase = "steer_binding";
        const worker = () =>
          events.find(
            (e) =>
              e.type === "run.fact" &&
              e.payload.stepId === "s2" &&
              e.payload.state === "bound",
          )?.payload;
        await wait(
          () =>
            unexpected ||
            !!worker() ||
            events.some(
              (e) =>
                e.type === "workflow.graph" ||
                e.type === "workflow.unavailable",
            ),
        );
        const target = worker();
        assert(
          !unexpected &&
            isRunFact(target) &&
            target.steer &&
            target.nativeThread &&
            target.nativeThread !== threadId &&
            target.nativeTurn &&
            target.attempt === 1 &&
            target.revisionId === r.revisionId &&
            target.hash === r.hash,
        );
        phase = "steer_receipt";
        await command({
          ...scope,
          type: "attempt.steer",
          stepId: "s2",
          attempt: 1,
          runId: target.runId,
          nativeThread: target.nativeThread,
          nativeTurn: target.nativeTurn,
          text: "Keep the summary exactly BETA, as originally requested.",
        });
        const receipts = events
          .filter((e) => e.type === "attempt.steering")
          .map((e) => e.payload);
        assert(
          receipts.every(isSteeringReceipt) &&
            receipts.every((v) => matchesSteering(target, v)),
        );
        assert.deepEqual(
          receipts.map((v) => v.status),
          ["pending", "accepted"],
        );
        console.log(
          "steering: one read-only worker, matching runtime acknowledgment",
        );
        phase = "steer_outcome";
      }
      if (retry && observer) {
        phase = "targeted_retry";
        await retryWorker(
          { events, command, wait },
          observer,
          scope,
          () => unexpected,
        );
        phase = "retry_outcome";
      }
      await wait(
        () =>
          unexpected ||
          events.some(
            (e) =>
              e.type === "workflow.graph" || e.type === "workflow.unavailable",
          ),
        135000,
      );
      const facts = events
        .filter((e) => e.type === "run.fact")
        .map((e) => e.payload)
        .filter(isRunFact);
      console.log("run:", facts.map((f) => f.state).join(","));
      assert(
        !unexpected &&
          facts.length === (retry ? 12 : 8) &&
          facts[0].state === "started" &&
          facts.at(-1)?.state === "completed",
      );
      const { runId } = facts[0];
      assert(
        facts.every(
          (f, i) =>
            f.index === i + 1 &&
            f.runId === runId &&
            f.hash === r.hash &&
            f.revisionId === r.revisionId,
        ),
      );
      phase = "identity";
      const turns = new Set([turnId]);
      const retryIndex = retry
        ? firstAttempt(facts, model, threadId, turns)
        : undefined;
      for (const step of draft.steps) {
        const attempt = retry && step.stepId === "s2" ? 2 : 1;
        const rows = facts.filter(
          (f) => f.stepId === step.stepId && f.attempt === attempt,
        );
        assert.deepEqual(
          rows.map((f) => f.state),
          ["dispatch", "bound", "succeeded"],
        );
        assert(
          rows.every(
            (f) =>
              f.attempt === attempt &&
              f.model === model &&
              f.harness === "codex" &&
              f.identity === "0.177.4",
          ),
        );
        assert.deepEqual(rows[0].inputs, []);
        const bound = rows[1];
        assert(
          bound.nativeThread &&
            bound.nativeTurn &&
            !turns.has(bound.nativeTurn),
        );
        turns.add(bound.nativeTurn);
        assert.equal(
          bound.nativeThread === threadId,
          step.executorProfileId === "main",
        );
        assert.equal(rows[2].detail, step.title);
      }
      phase = "observations";
      const usage = { planner: 0, main: 0, worker: 0 };
      for (const e of events.filter((e) => e.type === "agent.observed")) {
        const o = e.payload;
        assert(isObservation(o));
        if (reporting && o.kind === "reporter") continue;
        assert(o.kind === "usage");
        if (!o.origin) {
          assert(o.nativeThread === threadId && o.nativeTurn === turnId);
          usage.planner++;
          continue;
        }
        const bound = facts.find(
          (f) =>
            f.state === "bound" &&
            f.stepId === o.origin?.stepId &&
            f.attempt === o.origin?.attempt,
        );
        assert(
          bound &&
            o.origin.runId === runId &&
            o.nativeThread === bound.nativeThread &&
            o.nativeTurn === bound.nativeTurn &&
            o.origin.thread === o.nativeThread &&
            o.origin.turn === o.nativeTurn,
        );
        if (o.nativeThread === threadId) usage.main++;
        else usage.worker++;
      }
      console.log("usage:", usage);
      if (observer) {
        phase = "native_samples";
        assert(usage.planner && usage.main && usage.worker);
        observer.verify(events);
      }
      phase = "workflow";
      const graphs = events.filter((e) => e.type === "workflow.graph");
      assert(graphs.length === 1 && isWorkflowGraph(graphs[0].payload));
      const graph = graphs[0].payload;
      assert.deepEqual(graph.nodes.find((n) => n.stepId === "s1")?.retries, []);
      assert.deepEqual(
        graph.nodes.find((n) => n.stepId === "s2")?.retries,
        retry ? [retryIndex] : [],
      );
      assert(
        graph.runId === runId &&
          graph.hash === r.hash &&
          graph.status === "completed" &&
          graph.nodes.length === 2 &&
          !graph.artifacts.length,
      );
      assert(
        !events.some(
          (e) => e.type === "message.delta" || e.type === "approval.requested",
        ),
      );
      if (reporting) {
        phase = "independent_report";
        await wait(
          () =>
            unexpected || events.some((e) => e.type === "workflow.assessed"),
          55000,
        );
        const opinions = events.filter((e) => e.type === "workflow.assessed");
        assert(
          !unexpected &&
            opinions.length === 1 &&
            requests === 1 &&
            reports.length === 1,
        );
        const opinion = opinions[0].payload;
        assert(
          isWorkflowAssessment(opinion) &&
            opinion.model === reviewer &&
            opinion.hash === r.hash &&
            opinion.runId === runId &&
            opinion.summary &&
            opinion.result !== "unavailable",
        );
        assert(!turns.has(reports[0].nativeTurn));
        assert(
          reports[0].nativeThread !== threadId &&
            !facts.some((f) => f.nativeThread === reports[0].nativeThread),
        );
        turns.add(reports[0].nativeTurn);
        const samples = events.filter(
          (e) => e.type === "agent.observed" && e.payload.kind === "reporter",
        );
        assert(
          samples[0]?.payload.phase === "bound" &&
            samples.filter((e) => e.payload.phase === "bound").length === 1,
        );
        assert(
          samples.every(
            (e) =>
              !e.turnId &&
              e.payload.nativeThread === reports[0].nativeThread &&
              e.payload.nativeTurn === reports[0].nativeTurn &&
              e.payload.runId === runId &&
              e.payload.hash === r.hash &&
              e.payload.model === reviewer &&
              e.seq < opinions[0].seq,
          ),
        );
        const counts = samples.filter(
          (e) => e.payload.phase === "usage",
        ).length;
        assert(counts > 0);
        console.log("independent reporter usage samples:", counts);
        console.log(
          "independent report: separate temporary thread, two numbered outcomes, no tool activity",
        );
      }
      let feedback: Awaited<ReturnType<typeof askAboutRetry>> | undefined;
      if (follow && observer) {
        phase = "retry_followup";
        assert.deepEqual(readdirSync(workspace), [".corax"]);
        feedback = await askAboutRetry(
          { events, command, wait },
          codex,
          observer,
          graph,
          facts,
          { sessionId, threadId, model },
          () => unexpected,
        );
        assert(!turns.has(feedback.turn));
        turns.add(feedback.turn);
      }
      phase = "replay";
      const { sessions } = await command({ type: "session.list" });
      assert(
        sessions?.length === 1 &&
          sessions[0].id === sessionId &&
          sessions[0].threadId === threadId,
      );
      const replay: CoraxEvent[] = [];
      let lastSeq = 0;
      for (let i = 0; i < 32; i++) {
        const page = await command({
          type: "session.replay",
          sessionId,
          lastSeq,
        });
        assert(
          page.events && page.nextSeq !== undefined && page.nextSeq > lastSeq,
        );
        replay.push(...page.events);
        if (page.replayComplete) break;
        assert(i !== 31);
        lastSeq = page.nextSeq;
      }
      assert(
        replay.every(
          (e) => e.sessionId === sessionId && e.threadId === threadId,
        ),
      );
      assert.deepEqual(replay, events);
      if (steering)
        assert(
          steers === 1 &&
            replay.filter((e) => e.type === "attempt.steering").length === 2,
        );
      feedback?.replay(replay);
      if (snapshot && observer) {
        phase = "snapshot";
        const { backupName } = await command({ type: "history.backup" });
        assert(backupName && !unexpected);
        snapshot.backupName = backupName;
        observer.verify(events);
        assert.deepEqual(replay, events);
        process.send!({ version: 1, sessionId, threadId, backupName, events });
      }
      assert.deepEqual(readdirSync(workspace), [".corax"]);
      assert(!unexpected);
      console.log("verified:", {
        events: replay.length,
        threads: reporting || retry ? 3 : 2,
        turns: turns.size,
        groups: 1,
        files: 0,
      });
      phase = "cleanup";
    },
    snapshot,
  );
}
main().catch(() => {
  console.error("delegation probe failed:", phase);
  process.exitCode = 1;
});
