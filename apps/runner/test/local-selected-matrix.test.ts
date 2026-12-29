import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import test from "node:test";
import {
  defaultPolicy,
  isRunFact,
  orchestrationModes,
  participationModes,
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
  const turns: string[] = [],
    calls: string[] = [];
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
    bound?.({ nativeThread: "worker", nativeTurn: "worker-execution" });
    return output("worker", selected);
  };
  return { calls, turns, history: () => history };
}

for (const mode of orchestrationModes)
  for (const participation of participationModes)
    test(`local explicit selection ${mode}/${participation}: switch before planning and create only after review`, async (t) => {
      const policy = {
        ...defaultPolicy,
        mode,
        participation,
        report: "manual" as const,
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
      assert.equal(f.codex.threadStarts, 0);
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
        assert(
          result.turnId &&
            result.threadId === threadId &&
            result.sessionId === sessionId,
        );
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
        if (!i) assert(!store.latestPlan(sessionId));
      }
      const carrier = adapter.turns[0];
      assert.deepEqual(adapter.turns, [carrier, carrier]);
      const { revision, review } = store.latestPlan(sessionId)!;
      assert(!review);
      assert.deepEqual(revision.policy, policy);
      assert.deepEqual(revision.draft, sample.draft);
      assert.equal(revision.mainInstance, `codex:matrix:${carrier}`);
      assert.equal(revision.author, sample.model);
      assert.deepEqual(
        revision.executors?.map((e) => [e.id, e.model]),
        [[sample.main ? "main" : "codex", sample.model]],
      );
      const scope = {
        sessionId,
        hash: revision.hash,
        revisionId: revision.revisionId,
      };
      const run = { type: "run.start" as const, ...scope };
      await command(run, "run_refused");
      assert.deepEqual(readdirSync(f.workspace), [".corax"]);
      await command({ type: "plan.review", ...scope, decision: "approved" });
      assert.equal(store.latestPlan(sessionId)?.review?.actor, "local_user");
      assert(!events.some((e) => e.type === "run.fact"));
      assert.deepEqual(adapter.calls, []);
      assert.deepEqual(readdirSync(f.workspace), [".corax"]);
      await command(run);
      await probe.wait(
        () => events.some((e) => e.type === "workflow.graph"),
        2000,
      );
      const facts = events
        .filter((e) => e.type === "run.fact")
        .map((e) => e.payload)
        .filter(isRunFact);
      assert.deepEqual(
        facts.map((f) => f.state),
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
      const actor = sample.main ? carrier : "worker";
      assert.deepEqual(adapter.calls, [actor]);
      assert.equal(facts[2].nativeThread, actor);
      assert.equal(
        facts[2].nativeTurn,
        sample.main ? "main-execution" : "worker-execution",
      );
      assert(
        facts
          .slice(1, -1)
          .every(
            (fact) =>
              fact.model === sample.model && fact.hash === revision.hash,
          ),
      );
      const graph = store.workflow(sessionId, facts[0].runId);
      assert.equal(graph.nodes[0].evidence, facts[5].index);
      assert.equal(graph.artifacts[0].index, facts[4].index);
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
      assert.equal(store.listSessions(f.workspace).length, 1);
      assert.equal(f.codex.threadStarts, 1);
      assert.equal(f.codex.turnStarts, 2);
      assert.equal(adapter.history(), 0);
    });
