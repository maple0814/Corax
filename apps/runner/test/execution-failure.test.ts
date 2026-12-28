import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { isCoraxEvent, isRunFact, isWorkflowGraph } from "@corax/protocol";
import { CodexAppServer } from "../src/codex/app-server.js";
import { candidate } from "../src/codex/candidate.js";
import { projectWorkflow } from "../src/persistence/workflows.js";
import { setup, write, verify } from "./fixtures/executor-choice.js";
import { sendCommand, waitForMessage } from "./fixtures/runner-server.js";

const cases = [
  ["usageLimitExceeded", "executor_codex_limit"],
  ["unauthorized", "executor_codex_auth"],
  [
    { httpConnectionFailed: { httpStatusCode: 401 } },
    "executor_codex_connection",
  ],
  [
    { responseStreamConnectionFailed: { message: "PRIVATE_DETAIL" } },
    "executor_codex_stream_open",
  ],
  [
    { responseStreamDisconnected: { additionalDetails: "PRIVATE_DETAIL" } },
    "executor_codex_stream_lost",
  ],
  ["serverOverloaded", "executor_codex_overloaded"],
  ["badRequest", "executor_codex_request"],
  ["internalServerError", "executor_codex_internal"],
  [null, "executor_failed"],
  [{ unauthorized: {}, badRequest: {} }, "executor_failed"],
  ["PRIVATE_DETAIL", "executor_failed"],
  [["unauthorized"], "executor_failed"],
  ["empty_final", "invalid_output"],
  ["conflicting_snapshot", "invalid_output"],
  ["only_progress", "executor_empty"],
  ["late_invalid_final", "invalid_output"],
] as const;

function ambiguousAnswer(
  server: CodexAppServer,
  threadId: string,
  kind: string,
) {
  const text = JSON.stringify({
    summary: "ok",
    files: [{ path: "task.txt", text: "PRIVATE_DETAIL" }],
  });
  const progress = { type: "agentMessage", id: "p", phase: "commentary", text };
  const answer = { ...progress, id: "a", phase: "final_answer" };
  const emit = (item: typeof progress) =>
    server.emit("notification", {
      method: "item/completed",
      params: { threadId, turnId: "attempt", item },
    });
  emit(progress);
  if (kind !== "only_progress")
    emit(kind === "empty_final" ? { ...answer, text: "" } : answer);
  if (kind === "late_invalid_final") emit({ ...answer, text: "\0" });
  const items =
    kind === "conflicting_snapshot" ? [{ ...answer, text: "different" }] : [];
  server.emit("notification", {
    method: "turn/completed",
    params: { threadId, turn: { id: "attempt", status: "completed", items } },
  });
}

function terminal(
  server: CodexAppServer,
  threadId: string,
  id: string,
  info: unknown,
  status = "failed",
) {
  server.emit("notification", {
    method: "turn/completed",
    params: {
      threadId,
      turn: {
        id,
        status,
        error: { message: "PRIVATE_DETAIL unauthorized", codexErrorInfo: info },
      },
    },
  });
}

for (const [i, [info, expected]] of cases.entries()) {
  const own = i % 2 === 0;
  test(`${own ? "main" : "delegated"} candidate failure ${i + 1} stays on the bound attempt without a retry`, async (t) => {
    const { f, store, sessionId, threadId, port, propose } = await setup(t);
    const server = new CodexAppServer({ cwd: f.workspace, env: {} });
    const target = own ? threadId : "worker";
    let starts = 0;
    server.startTurn = async (thread) => {
      starts++;
      assert.equal(thread, target);
      terminal(server, "sibling", "attempt", "serverOverloaded");
      terminal(server, target, "old", "badRequest");
      if (expected === "invalid_output" || expected === "executor_empty")
        ambiguousAnswer(server, target, info);
      else terminal(server, target, "attempt", info);
      terminal(server, target, "attempt", "unauthorized");
      return { id: "attempt", raw: {} };
    };
    port.generateInThread = (thread, prompt, model, signal, bound) =>
      candidate(server, thread, model, prompt, signal, bound);
    port.generateCandidate = (prompt, model, signal, bound) =>
      candidate(server, "worker", model, prompt, signal, bound);
    const plan = await propose(
      own ? "/corax orchestrate build" : "@codex build",
      [{ ...write, retryPolicy: { maxRetries: 1 } }, verify],
    );
    assert(plan);
    assert.equal(plan.draft.steps[0].executorProfileId, own ? "main" : "codex");
    const scope = { sessionId, revisionId: plan.revisionId, hash: plan.hash };
    assert(
      (
        await sendCommand(f, "approve", {
          ...scope,
          type: "plan.review",
          decision: "approved",
        })
      ).ok,
    );
    assert.equal(starts, 0);
    const done = waitForMessage(
      f.socket,
      (m) => isCoraxEvent(m.event) && m.event.type === "workflow.graph",
    );
    assert((await sendCommand(f, "run", { ...scope, type: "run.start" })).ok);
    await done;
    assert.deepEqual(readdirSync(f.workspace), [".corax"]);
    const { events } = store.listEvents(sessionId, 0);
    const facts = events
      .filter((e) => e.type === "run.fact")
      .map((e) => e.payload)
      .filter(isRunFact);
    assert.deepEqual(
      facts.map((f) => f.state),
      ["started", "dispatch", "bound", "failed", "failed"],
    );
    assert.equal(facts[2].nativeThread, target);
    assert.equal(facts[3].detail, expected);
    assert.equal(facts[3].attempt, 1);
    assert(!JSON.stringify(events).includes("PRIVATE_DETAIL"));
    const graph = store.workflow(sessionId, facts[0].runId);
    assert(isWorkflowGraph(graph));
    assert.deepEqual(
      graph.nodes.map((n) => [n.state, n.error, n.evidence]),
      [
        ["failed", expected, 4],
        ["skipped", null, 0],
      ],
    );
    assert.deepEqual(graph.artifacts, []);
    const exported = join(
      dirname(store.path),
      store.exportReport(sessionId, graph.runId),
    );
    assert.doesNotMatch(
      readFileSync(exported, "utf8"),
      /PRIVATE_DETAIL|executor_|codexErrorInfo/,
    );
    const copy = new DatabaseSync(join(dirname(store.path), store.backup()), {
      readOnly: true,
    });
    try {
      assert.deepEqual(projectWorkflow(copy, sessionId, graph.runId), graph);
    } finally {
      copy.close();
    }
    assert.equal(starts, 1);
    assert.deepEqual(server.eventNames(), []);
  });
}
