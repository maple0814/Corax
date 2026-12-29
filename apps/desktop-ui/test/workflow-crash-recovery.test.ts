import { referencePrompt } from "../../runner/src/context/turn-input.js";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  isRunFact,
  runEnded,
  type CoraxEvent,
  type WorkflowGraph,
} from "@corax/protocol";
import type { SqliteStore } from "../../runner/src/persistence/sqlite-store.js";
import { client } from "../../runner/test/fixtures/cold-processes.js";
import { verifyRestoredTwice } from "../../runner/test/fixtures/restore-copy.js";
import { runToFault } from "../../runner/test/fixtures/run-to-fault.js";
import {
  startFixture,
  type Fixture,
} from "../../runner/test/fixtures/runner-server.js";
import {
  initialConversationState,
  conversationReducer,
  type ConversationUiState,
} from "../src/app/conversation-reducer.js";
import {
  attemptKey,
  executionLabel,
} from "../src/features/workbench/workflow-attempts.js";
import { workflowFollowup } from "../src/features/workbench/workflow-followup.js";
import { projectFlow } from "../src/features/workbench/workflow-projection.js";
import { translate } from "../src/i18n/index.js";

const faults = [
  ["retry-queued", 2, "retry"],
  ["retry-dispatch", 2, "dispatch"],
  ["retry-bound", 3, "bound"],
] as const;
const local = { historySource: "corax" as const };

function checkDesktop(
  events: CoraxEvent[],
  graph: WorkflowGraph,
  last: string,
) {
  const { sessionId, threadId } = events[0];
  let state: ConversationUiState = {
    ...initialConversationState,
    sessionId,
    threadId,
  };
  for (const event of events)
    state = conversationReducer(state, {
      type: "runner_event",
      event,
      live: false,
    });
  const log = state.facts!;
  const flow = projectFlow(
    state.plans!.at(-1)!,
    log,
    state.workflows![0],
    state.instances,
  );
  assert.equal(flow.phase, "final");
  assert.deepEqual(flow.final, graph);
  const [later, guard, notify] = flow.nodes;
  assert.deepEqual(later.blockedBy, []);
  assert.deepEqual(later.attempts, []);
  const key = (step: string, n = 1) => attemptKey(graph.runId, step, n);
  const rows = state.instances!.filter(
    (row) => row.fact?.runId === graph.runId,
  );
  assert(rows.every((row) => row.end));
  assert.deepEqual(
    Object.fromEntries(rows.map((row) => [row.key, row.state])),
    {
      [key("later")]: "skipped",
      [key("notify")]: "completed",
      [key("guard")]: "retry",
      ...(last === "retry" ? {} : { [key("guard", 2)]: "unknown" }),
    },
  );
  assert.deepEqual(
    notify.attempts.map((a) => a.target),
    [{ key: key("notify") }],
  );
  assert.deepEqual(
    guard.attempts.map((a) => a.target),
    [
      { key: key("guard") },
      ...(last === "retry"
        ? []
        : [last === "bound" ? { key: key("guard", 2) } : "unbound"]),
    ],
  );
  for (const language of ["zh-CN", "en-US"] as const) {
    const t = (k: Parameters<typeof translate>[1]) => translate(language, k);
    const draft = workflowFollowup(t, flow)!;
    assert(draft.includes(`${t("run_interrupted")} #${flow.terminalIndex}`));
    assert.equal(draft.split(t("run_interrupted")).length, 2);
    assert(draft.includes(t("followupNoOutcome")));
    assert(draft.includes(`${t("run_succeeded")} #${notify.actual!.evidence}`));
    assert(draft.includes(t("flowSkipped")));
    assert.doesNotMatch(draft, /PRIVATE_|worker-turn|guard1|guard2/);
    assert.equal(
      executionLabel(t, guard.actual!.state),
      t("followupNoOutcome"),
    );
  }
}

async function switchModel(
  f: Fixture,
  sessionId: string,
  threadId: string,
  summary: string,
) {
  const send = client(f.socket);
  const prompts: string[] = [];
  f.codex.startThread = async () => ({ id: "fresh-thread", raw: {} });
  f.codex.startTurn = async (id, text, selection, _mode, references) => {
    assert.equal(id, "fresh-thread");
    assert.equal(selection?.id, "other");
    prompts.push(referencePrompt(text!, references ?? {}));
    return { id: "fresh-turn", raw: {} };
  };
  assert((await send({ type: "models.list" })).ok);
  const next = await send({
    ...local,
    type: "turn.send",
    sessionId,
    selection: { id: "other" },
    messageId: "after-crash",
    text: "What happened?",
  });
  assert(next.turnId, next.error?.code);
  assert.equal(next.threadId, threadId);
  assert.equal(prompts.length, 1);
  assert.equal(JSON.parse(prompts[0].split("\n")[1]).history, summary);
  assert.doesNotMatch(prompts[0], /PRIVATE_|worker-turn|guard1|guard2/);
}

for (const [stage, calls, last] of faults)
  test(`mixed retry crash: ${stage}, local replay and handoff`, async (t) => {
    const root = realpathSync(
      mkdtempSync(join(tmpdir(), "corax-mixed-crash-")),
    );
    const workspace = join(root, "workspace");
    mkdirSync(workspace);
    t.after(() => rmSync(root, { recursive: true, force: true }));
    await runToFault(root, workspace, stage, calls);
    let baseline: CoraxEvent[] | undefined;
    for (let i = 0; i < 2; i++) {
      let db!: SqliteStore;
      const f = await startFixture(
        root,
        workspace,
        `dev-recover-${i}`,
        (store) => {
          db = store;
        },
      );
      try {
        const send = client(f.socket);
        const delegated = t.mock.method(f.codex, "generateCandidate");
        f.codex.models = ["mock", "other"].map((id) => ({
          id,
          name: id,
          isDefault: id === "mock",
          efforts: [],
        }));
        Object.assign(f.codex, {
          providerInstanceId: "codex:" + "ab".repeat(16),
          threadModel: () => "other",
        });
        const sessions = db.listSessions(workspace);
        assert.equal(sessions.length, 1);
        const { id: sessionId, threadId } = sessions[0];
        const events = db.listEvents(sessionId, 0).events;
        if (baseline) assert.deepEqual(events, baseline);
        baseline = events;
        const facts = events
          .filter((e) => e.type === "run.fact")
          .map((e) => e.payload)
          .filter(isRunFact);
        assert.deepEqual(
          facts.filter(runEnded).map((x) => [x.state, x.detail]),
          [["interrupted", "runner_restart"]],
        );
        const { revisionId, hash, runId } = facts[0];
        const scope = { sessionId, revisionId, hash };
        const graph = db.workflow(sessionId, runId);
        assert.deepEqual(
          events
            .filter((e) => e.type === "workflow.graph")
            .map((e) => e.payload),
          [graph],
        );
        assert.equal(graph.status, "interrupted");
        assert.equal(facts.at(-2)?.state, last);
        const n = facts.at(-2)!.index;
        assert.deepEqual(
          graph.nodes.map((x) => [
            x.stepId,
            x.state,
            x.evidence,
            x.model,
            x.dependsOn,
          ]),
          [
            ["guard", "interrupted", n, "mock", []],
            ["later", "skipped", 0, "mock", ["guard"]],
            ["notify", "succeeded", 6, "mock", []],
          ],
        );
        assert.deepEqual(graph.nodes[0].retries, [8]);
        assert.equal(
          facts.filter((x) => x.state === "dispatch").length,
          last === "retry" ? 2 : 3,
        );
        const opened = await send({
          ...local,
          type: "session.open",
          sessionId,
        });
        assert(opened.ok && opened.threadId === threadId);
        assert(!(await send({ ...scope, type: "run.start" })).ok);
        for (const type of ["attempt.retry", "attempt.stop"] as const)
          assert(
            !(
              await send({
                ...scope,
                type,
                runId,
                stepId: "guard",
                attempt: last === "retry" ? 1 : 2,
              })
            ).ok,
          );
        f.codex.emitNotification("turn/completed", {
          threadId: "guard2",
          turn: { id: "worker-turn", status: "completed" },
        });
        const replay: CoraxEvent[] = [];
        const list = db.listEvents.bind(db);
        // Split even the adjacent terminal and graph into distinct WS responses.
        db.listEvents = (id, cursor) => {
          const page = list(id, cursor);
          return {
            events: page.events.slice(0, 1),
            hasMore: page.hasMore || page.events.length > 1,
          };
        };
        for (const event of events) {
          const page = await send({
            ...local,
            type: "session.replay",
            sessionId,
            lastSeq: replay.at(-1)?.seq ?? 0,
          });
          assert.deepEqual(page.events, JSON.parse(JSON.stringify([event])));
          assert.equal(page.replayComplete, event === events.at(-1));
          replay.push(...page.events!);
        }
        db.listEvents = list;
        const preview = await send({
          ...local,
          type: "agent.handoff",
          target: "codex",
          sessionId,
        });
        const summary = preview.handoff?.summary;
        assert(summary, preview.error?.code);
        assert.equal(db.latestSequence(), events.at(-1)?.seq);
        assert.equal(f.codex.turnStarts + f.codex.threadStarts, 0);
        if (!i)
          verifyRestoredTwice(db, (copy) => {
            assert.deepEqual(copy.listEvents(sessionId, 0).events, events);
            assert.deepEqual(copy.workflow(sessionId, runId), graph);
          });
        if (i) await switchModel(f, sessionId, threadId, summary);
        assert.equal(delegated.mock.callCount(), 0);
        assert.deepEqual(readdirSync(workspace), [".corax"]);
        const context = JSON.parse(summary.split("\n").at(-1)!);
        assert.equal(context.status, "interrupted");
        assert.equal(context.runId, runId);
        assert.deepEqual(context.steps, [
          { step: 1, state: "unknown", lastObservation: n, retries: 1 },
          { step: 2, state: "skipped", evidence: 0, retries: 0 },
          { step: 3, state: "succeeded", evidence: 6, retries: 0 },
        ]);
        checkDesktop(replay, graph, last);
      } finally {
        f.socket.close();
        await f.stopRunner();
      }
    }
  });
