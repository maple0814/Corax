import { referencePrompt } from "../apps/runner/src/context/turn-input.js";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import {
  defaultPolicy,
  isPlanView,
  isRunFact,
  isWorkflowGraph,
  record,
} from "@corax/protocol";
import type {
  CodexNotification,
  CodexServerRequest,
} from "../apps/runner/src/codex/app-server.js";
import { withDelegationRunner } from "./fixtures/delegation-runner.js";
import { prepareFollowup } from "./fixtures/analysis-followup.js";

let phase = "start";
const args = {
  title: "Count vowels",
  task: "Return exactly TWO as your summary. No tools or files.",
  check: "Summary equals TWO",
};
const receipt = "Proposal received for review. Not approved or executed.";
function failedTurn(error: unknown) {
  // Log a bounded category only. Native errors can contain arbitrary text.
  const info = record(error) && error.codexErrorInfo;
  for (const key of [
    "usageLimitExceeded",
    "unauthorized",
    "httpConnectionFailed",
    "responseStreamConnectionFailed",
    "responseStreamDisconnected",
    "serverOverloaded",
    "badRequest",
    "internalServerError",
  ]) {
    if (key === info || (record(info) && Object.hasOwn(info, key)))
      return `turn_failed:${key}`;
  }
  return "turn_failed:unclassified";
}
async function main() {
  const follow = process.argv[2] === "--followup";
  assert(
    process.platform === "darwin" && process.argv.length === (follow ? 3 : 2),
  );
  await withDelegationRunner(async (probe, codex, workspace) => {
    const { command, events, wait } = probe;
    let feedback: Awaited<ReturnType<typeof prepareFollowup>> | undefined;
    assert(codex.analysisTool && !codex.history);
    const policy = {
      ...defaultPolicy,
      mode: "manual",
      participation: "coordinate",
      report: "manual",
    } as const;
    await command({ type: "policy.set", policy });
    phase = "thread";
    const { sessionId, threadId } = await command({ type: "session.create" });
    assert(sessionId && threadId && codex.hasAnalysisTool(threadId));
    const model = codex.threadModel(threadId);
    assert(model);
    assert.deepEqual(readdirSync(workspace), [".corax"]);
    let invalid = false,
      calls = 0,
      sent = 0,
      rpc: number | string | undefined,
      approvedInput: unknown,
      forwarded = 0,
      toolItem: string | undefined,
      nativeTurn: string | undefined;
    const trace: string[] = [];
    const turns: string[][] = [];
    function fail(reason: string) {
      if (!invalid) console.error("native check failed:", reason);
      invalid = true;
    }
    const observe = ({ method, params: p }: CodexNotification) => {
      if (method === "turn/started" || method === "turn/completed") {
        if (
          turns.length >= (feedback ? 6 : 4) ||
          !record(p.turn) ||
          typeof p.threadId !== "string" ||
          typeof p.turn.id !== "string" ||
          p.turn.status !==
            (method === "turn/started" ? "inProgress" : "completed")
        ) {
          return fail(
            record(p.turn) && p.turn.status === "failed"
              ? failedTurn(p.turn.error)
              : "turn_shape_or_status",
          );
        }
        turns.push([method, p.threadId, p.turn.id]);
        return;
      }
      if (method !== "item/started" && method !== "item/completed") return;
      const item = p.item;
      if (!record(item)) {
        return fail("item_shape");
      }
      if (
        typeof item.type === "string" &&
        ["userMessage", "agentMessage", "reasoning"].includes(item.type)
      )
        return;
      if (
        item.type !== "dynamicToolCall" ||
        p.threadId !== threadId ||
        item.tool !== "corax_propose_analysis" ||
        !isDeepStrictEqual(item.arguments, args) ||
        typeof item.id !== "string" ||
        typeof p.turnId !== "string"
      ) {
        return fail(
          item.type !== "dynamicToolCall"
            ? "unexpected_item"
            : !isDeepStrictEqual(item.arguments, args)
              ? "arguments_changed"
              : "tool_identity",
        );
      }
      if (method === "item/started" && !toolItem) {
        nativeTurn = p.turnId;
        toolItem = item.id;
        trace.push("started");
      } else if (
        method === "item/completed" &&
        item.id === toolItem &&
        p.turnId === nativeTurn &&
        item.success === true &&
        item.status === "completed"
      )
        trace.push("completed");
      else fail("tool_status");
    };
    const request = ({ id, method, params: p }: CodexServerRequest) => {
      if (
        method !== "item/tool/call" ||
        p.threadId !== threadId ||
        p.turnId !== nativeTurn ||
        p.callId !== toolItem ||
        p.tool !== "corax_propose_analysis" ||
        !isDeepStrictEqual(p.arguments, args) ||
        ++calls !== 1
      ) {
        return fail("unexpected_request");
      }
      rpc = id;
      trace.push("request");
    };
    const respond = codex.respondToServerRequest.bind(codex);
    codex.respondToServerRequest = (id, result) => {
      if (
        invalid ||
        id !== rpc ||
        !isDeepStrictEqual(result, {
          success: true,
          contentItems: [{ type: "inputText", text: receipt }],
        }) ||
        ++sent !== 1
      ) {
        fail("unexpected_response");
        throw Error("unexpected_response");
      }
      respond(id, result);
    };
    const send = codex.startTurn.bind(codex);
    codex.startTurn = async (id, text, selection, mode, references) => {
      assert(!invalid && !mode && forwarded < (feedback ? 3 : 2));
      if (!forwarded) {
        assert(
          id === threadId &&
            !selection &&
            text.startsWith("You are the read-only Corax planner."),
        );
      } else if (forwarded === 1) {
        assert(approvedInput && id !== threadId && !codex.hasAnalysisTool(id));
        assert.equal(selection?.id, model);
        assert(text.startsWith("Complete ONLY this approved step."));
        assert.deepEqual(JSON.parse(text.split("\n").at(-1)!), approvedInput);
      } else {
        assert(feedback && id === threadId && !selection);
        assert.equal(codex.threadModel(id), model);
        assert.equal(referencePrompt(text, references ?? {}), feedback.prompt);
      }
      forwarded++;
      return send(id, text, selection, mode, references);
    };
    codex.on("notification", observe);
    codex.prependListener("request", request);
    try {
      phase = "tool_turn";
      const { turnId } = await command({
        type: "turn.send",
        sessionId,
        text: `/corax delegate Use only corax_propose_analysis once, with exactly the following arguments (do not paraphrase): ${JSON.stringify(args)}. Do not read files or use other tools. Finish immediately after the receipt.`,
      });
      assert(turnId);
      await wait(
        () =>
          invalid ||
          events.some((e) =>
            ["turn.completed", "turn.failed", "turn.interrupted"].includes(
              e.type,
            ),
          ),
        90000,
      );
      phase = "receipt";
      assert(!invalid && nativeTurn === turnId && sent === 1 && calls === 1);
      assert.deepEqual(trace, ["started", "request", "completed"]);
      assert.deepEqual(turns, [
        ["turn/started", threadId, turnId],
        ["turn/completed", threadId, turnId],
      ]);
      const plan = events.filter((e) => e.type === "plan.revised");
      assert(
        plan.length === 1 &&
          plan[0].turnId === turnId &&
          isPlanView(plan[0].payload) &&
          !plan[0].payload.review,
      );
      const { revision: r } = plan[0].payload;
      assert.deepEqual(r.policy, policy);
      assert(
        r.workspace === workspace &&
          r.sessionId === sessionId &&
          r.mainInstance?.endsWith(":" + threadId) &&
          r.executors?.length === 1 &&
          r.executors[0].harness === "codex" &&
          r.executors[0].model === codex.threadModel(threadId),
      );
      assert.deepEqual(r.draft, {
        summary: args.title,
        risks: [],
        steps: [
          {
            stepId: "analysis",
            title: args.title,
            description: args.task,
            dependsOn: [],
            allowedCapabilities: ["read"],
            executorProfileId: "codex",
            acceptanceCriteria: [args.check],
            timeout: 120,
            retryPolicy: { maxRetries: 0 },
            workspaceScope: [],
            expectedArtifacts: [],
          },
        ],
      });
      phase = "review";
      const scope = { sessionId, revisionId: r.revisionId, hash: r.hash };
      await command({ ...scope, type: "run.start" }, "run_refused");
      assert(
        !events.some((e) =>
          /^(run|approval|activity)\.|^plan.reviewed$/.test(e.type),
        ),
      );
      assert.deepEqual(readdirSync(workspace), [".corax"]);
      await command({ ...scope, type: "plan.review", decision: "approved" });
      const approved = events.filter((e) => e.type === "plan.reviewed");
      assert(
        approved.length === 1 &&
          isPlanView(approved[0].payload) &&
          approved[0].payload.review?.decision === "approved" &&
          approved[0].payload.review.hash === r.hash,
      );
      phase = "execution";
      approvedInput = { step: r.draft.steps[0], files: [] };
      await command({ ...scope, type: "run.start" });
      await wait(
        () =>
          invalid ||
          events.some((e) =>
            ["workflow.graph", "workflow.unavailable"].includes(e.type),
          ),
        135000,
      );
      const facts = events
        .filter((e) => e.type === "run.fact")
        .map((e) => e.payload)
        .filter(isRunFact);
      assert.deepEqual(
        facts.map((f) => f.state),
        ["started", "dispatch", "bound", "succeeded", "completed"],
      );
      const actor = facts[2];
      assert(
        actor.nativeThread &&
          actor.nativeThread !== threadId &&
          actor.nativeTurn &&
          actor.nativeTurn !== turnId &&
          actor.stepId === "analysis" &&
          actor.attempt === 1,
      );
      assert(
        facts.every(
          (f, i) =>
            f.index === i + 1 &&
            f.runId === actor.runId &&
            f.hash === r.hash &&
            f.revisionId === r.revisionId,
        ),
      );
      assert.deepEqual(facts[1].inputs, []);
      assert.equal(forwarded, 2);
      assert.deepEqual(turns, [
        ["turn/started", threadId, turnId],
        ["turn/completed", threadId, turnId],
        ["turn/started", actor.nativeThread, actor.nativeTurn],
        ["turn/completed", actor.nativeThread, actor.nativeTurn],
      ]);
      assert.equal(facts[3].detail, "TWO");
      const graph = events.find((e) => e.type === "workflow.graph")?.payload;
      assert(
        isWorkflowGraph(graph) &&
          graph.status === "completed" &&
          graph.runId === actor.runId &&
          graph.nodes.length === 1 &&
          !graph.artifacts.length,
      );
      assert(!invalid && !events.some((e) => e.type === "message.delta"));
      if (follow) {
        phase = "draft";
        assert.deepEqual(readdirSync(workspace), [".corax"]);
        feedback = await prepareFollowup(probe, graph, threadId, model);
        codex.on("notification", feedback.observe);
        phase = "followup";
        const next = await feedback.send(sessionId, () => invalid);
        assert(next !== turnId && next !== actor.nativeTurn);
        assert.equal(forwarded, 3);
        assert.deepEqual(turns.slice(4), [
          ["turn/started", threadId, next],
          ["turn/completed", threadId, next],
        ]);
        assert.deepEqual(
          events.filter((e) => e.type === "run.fact").map((e) => e.payload),
          facts,
        );
      }
      phase = "replay";
      const replay = await command({
        type: "session.replay",
        sessionId,
        lastSeq: 0,
      });
      assert(replay.replayComplete);
      assert.deepEqual(replay.events, events);
      feedback?.replay(replay.events!);
      assert(!JSON.stringify(replay.events).includes(receipt));
      assert(
        !invalid && !events.some((e) => /^(approval|activity)\./.test(e.type)),
      );
      assert(
        events.every(
          (e) => e.sessionId === sessionId && e.threadId === threadId,
        ),
      );
      assert.equal(
        (await command({ type: "session.list" })).sessions?.length,
        1,
      );
      assert.deepEqual(readdirSync(workspace), [".corax"]);
      console.log({
        groups: 1,
        threads: new Set(turns.map((t) => t[1])).size,
        turns: turns.length / 2,
        forwarded,
        model,
        files: 0,
        early: "refused",
        review: "approved",
        facts: facts.length,
        events: events.length,
      });
      phase = "cleanup";
    } finally {
      if (feedback) codex.off("notification", feedback.observe);
      codex.off("notification", observe);
      codex.off("request", request);
      codex.startTurn = send;
      codex.respondToServerRequest = respond;
      console.log({
        trace,
        calls,
        sent,
        invalid,
        forwarded,
        model,
        files: readdirSync(workspace).filter((name) => name !== ".corax")
          .length,
      });
    }
  }, "temporary-analysis-tool");
}
main().catch(() => {
  console.error("analysis tool probe failed:", phase);
  process.exitCode = 1;
});
