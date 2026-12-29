import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import {
  defaultPolicy,
  isImplementation,
  isRunFact,
  type AgentBinding,
  type ModelSelection,
} from "@corax/protocol";
import { connect } from "../../../scripts/fixtures/delegation-runner.js";
import {
  checkMatrixResult,
  marker,
} from "../../../scripts/fixtures/matrix-project.js";
import { scenario } from "../../../scripts/fixtures/matrix-scenario.js";
import type { CodexAppServerPort } from "../src/codex/app-server.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { ApprovedFiles } from "../src/workspace/approved-files.js";
import { openFixture, type FakeCodex } from "./fixtures/runner-server.js";

function localAdapter(agent: FakeCodex, model: string) {
  const start = agent.startTurn.bind(agent);
  const accepted = new Map<string, string>();
  const turns: string[] = [];
  const calls: string[] = [];
  let history = 0;
  const forbidden = async () => {
    history++;
    throw new Error("native_history_forbidden");
  };
  const adapter = Object.assign(agent, {
    providerInstanceId: "codex:matrix",
    history: { list: forbidden, read: forbidden, resume: forbidden },
    matchesThreadWorkspace: forbidden,
    threadModel: (thread: string) => accepted.get(thread) ?? "carrier-default",
    startTurn: async (
      thread: string,
      text: string,
      selection?: ModelSelection,
      mode?: "plan",
      references?: Parameters<FakeCodex["startTurn"]>[4],
    ) => {
      assert(selection);
      const result = await start(thread, text, selection, mode, references);
      accepted.set(thread, selection.id);
      turns.push(thread);
      return result;
    },
  });
  agent.models = ["carrier-default", "first-choice", model].map((id, i) => ({
    id,
    name: id,
    isDefault: i === 0,
    efforts: [],
  }));
  const port: CodexAppServerPort = adapter;
  const output = (thread: string, selected: string) => {
    assert.equal(selected, model);
    calls.push(thread);
    return JSON.stringify({ summary: "ALPHA", files: [marker] });
  };
  port.generateInThread = async (thread, _prompt, selected, _signal, bound) => {
    assert.equal(thread, turns[1]);
    bound?.({ nativeThread: thread, nativeTurn: "main-execution" });
    return output(thread, selected);
  };
  port.generateCandidate = async (_prompt, selected, _signal, bound) => {
    if (!bound)
      return JSON.stringify({
        result: "evidence_only",
        summary: "offline evidence",
      });
    bound({ nativeThread: "worker", nativeTurn: "worker-execution" });
    return output("worker", selected);
  };
  return { calls, turns, history: () => history };
}

for (const report of ["manual", "workflow", "changes"] as const)
  test(`selected model and ${report} report preserve the approved workflow contract`, async (t) => {
    const policy = {
      ...defaultPolicy,
      mode: "suggest" as const,
      participation: "adaptive" as const,
      report,
      parallel: 1,
    };
    const sample = scenario(policy, true);
    let store!: SqliteStore;
    const f = await openFixture((db) => {
      store = db;
    });
    const adapter = localAdapter(f.codex, sample.model);
    const probe = connect(f);
    t.after(async () => {
      await probe.close();
      await f.close();
    });
    await probe.ready();
    const { command, events } = probe;
    await command({ type: "policy.set", policy });
    const catalog = (await command({ type: "models.list" })).models!;
    const historySource = "corax" as const;
    const { sessionId, threadId } = await command({
      type: "session.create",
      historySource,
    });
    assert(sessionId && threadId);
    for (const [i, id] of ["first-choice", sample.model].entries()) {
      assert(catalog.some((m) => m.id === id && !m.isDefault));
      const result = await command({
        type: "turn.send",
        historySource,
        sessionId,
        selection: { id },
        text: i ? sample.planning : sample.ordinary,
        messageId: `question-${i}`,
      });
      assert(result.turnId && result.threadId === threadId);
      const { turnId } = result;
      const native: AgentBinding = store.bindings.latest(sessionId)!;
      assert(
        native.nativeId !== threadId && native.persistence === "persistent",
      );
      assert.equal(adapter.turns[i], native.nativeId);
      assert.deepEqual(f.codex.selections[i], { id });
      const notify = f.codex.emitNotification.bind(f.codex);
      notify("turn/started", {
        threadId: native.nativeId,
        turn: { id: turnId },
      });
      notify("item/agentMessage/delta", {
        threadId: native.nativeId,
        turnId,
        itemId: `answer-${i}`,
        delta: i ? JSON.stringify(sample.draft) : "READY",
      });
      notify("turn/completed", {
        threadId: native.nativeId,
        turn: { id: turnId, status: "completed" },
      });
      await probe.wait(
        () =>
          events.some(
            (e) => e.type === "turn.completed" && e.turnId === turnId,
          ),
        2000,
      );
    }
    const carrier = adapter.turns[0];
    assert.deepEqual(adapter.turns, [carrier, carrier]);
    const { revision, review } = store.latestPlan(sessionId)!;
    assert(!review);
    assert.deepEqual(revision.policy, policy);
    assert.deepEqual(revision.draft, sample.draft);
    assert.equal(revision.mainInstance, `codex:matrix:${carrier}`);
    assert.equal(revision.author, sample.model);
    const scope = {
      sessionId,
      hash: revision.hash,
      revisionId: revision.revisionId,
    };
    const run = { type: "run.start" as const, ...scope };
    await command(run, "run_refused");
    assert.deepEqual(readdirSync(f.workspace), [".corax"]);
    await command({ type: "plan.review", ...scope, decision: "approved" });
    await command(run);
    await probe.wait(
      () => events.some((e) => e.type === "workflow.graph"),
      2000,
    );

    const facts = events
      .filter((e) => e.type === "run.fact")
      .map((e) => e.payload)
      .filter(isRunFact);
    const runId = facts[0].runId;
    if (report === "manual") {
      await new Promise<void>((resolve) => setImmediate(resolve));
      assert.equal(
        events.filter((e) => e.type === "workflow.assessed").length,
        0,
      );
    } else {
      await probe.wait(
        () =>
          events.some(
            (e) =>
              e.type === "diagram.created" &&
              isImplementation(e.payload) &&
              e.payload.basis === runId,
          ) &&
          events.some(
            (e) => e.type === "workflow.assessed" && e.payload.runId === runId,
          ),
        2000,
      );
    }
    assert.deepEqual(
      facts.map((fact) => fact.state),
      [
        "started",
        "dispatch",
        "bound",
        "intent",
        "created",
        "succeeded",
        "completed",
      ],
    );
    assert.deepEqual(adapter.calls, [carrier]);
    const reports = events
      .map((e) => e.payload)
      .filter(isImplementation)
      .filter((value) => value.basis === runId);
    if (report === "manual") assert.equal(reports.length, 0);
    else {
      assert.equal(reports.length, 1);
      assert.equal(reports[0].source, "workflow");
      assert.equal(reports[0].basis, runId);
      assert.equal(reports[0].status, "completed");
      assert.equal(reports[0].changes, 1);
    }
    const files = new ApprovedFiles(f.workspace);
    const receipt = checkMatrixResult(files, events);
    const count = events.length;
    await command(run, "run_refused");
    const replay = await command({
      type: "session.replay",
      historySource,
      sessionId,
      lastSeq: 0,
    });
    assert(replay.replayComplete && events.length === count);
    assert.deepEqual(replay.events, events);
    assert.deepEqual(checkMatrixResult(files, events), receipt);
    assert.equal(adapter.history(), 0);
  });
