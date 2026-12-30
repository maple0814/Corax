import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import {
  isSteeringReceipt,
  matchesSteering,
  isPlanView,
  isObservation,
  record,
  isRunFact,
  isWorkflowGraph,
  isWorkflowAssessment,
  type WorkflowGraph,
  type RunFact,
} from "@corax/protocol";
import { workspaceDatabasePath } from "../../apps/runner/src/persistence/session-repository.js";
import { returnedDatabase } from "./project-probe.js";

// Inspect only the newly registered probe database, after Runner shutdown.
export function verifyIntervention(
  workspace: string,
  delegation?: "native" | "fixture",
) {
  returnedDatabase(workspace);
  const db = new DatabaseSync(workspaceDatabasePath(workspace), {
    readOnly: true,
  });
  try {
    const value = (query: string) =>
      Object.values(db.prepare(query).get() ?? {})[0];
    assert.equal(value("PRAGMA quick_check"), "ok");
    for (const table of [
      "conversation",
      "thread",
      "turn",
      "agent_binding",
      "agent_binding WHERE persistence='persistent'",
    ])
      assert.equal(value(`SELECT count(*) FROM ${table}`), 1);
    const log = db
      .prepare(
        "SELECT session_id, thread_id, turn_id, type, payload_json FROM event ORDER BY seq",
      )
      .all();
    const rows = (type: string) =>
      log
        .filter((r) => r.type === type)
        .map((r): unknown => JSON.parse(String(r.payload_json)));
    const only = (type: string) => {
      const data = rows(type);
      assert.equal(data.length, 1);
      return data[0];
    };
    const plan = only("plan.reviewed"),
      graph = only("workflow.graph"),
      summary = only("workflow.assessed");
    assert(
      isPlanView(plan) &&
        isWorkflowGraph(graph) &&
        isWorkflowAssessment(summary),
    );
    assert(
      log.every(
        (row) =>
          row.session_id === plan.revision.sessionId &&
          row.thread_id === log[0].thread_id,
      ),
    );
    assert.equal(plan.review?.actor, "local_user");
    assert.equal(plan.review?.decision, "approved");
    assert.equal(
      plan.revision.author,
      delegation === "native" ? "sunhub/gpt-6.3-astra" : "fixture-next",
    );
    assert.equal(plan.revision.workspace, workspace);
    const proposed = only("plan.revised");
    assert(isPlanView(proposed) && !proposed.review);
    assert.deepEqual(proposed.revision, plan.revision);
    assert.equal(
      rows("activity.updated").length + rows("approval.requested").length,
      0,
    );
    assert.equal(graph.revisionId, plan.revision.revisionId);
    assert.equal(graph.hash, plan.review.hash);
    assert.equal(graph.status, "completed");
    assert.equal(
      graph.tests.length + graph.commands.length + graph.artifacts.length,
      0,
    );
    if (delegation === "native")
      assert(summary.result !== "unavailable" && summary.summary);
    else assert.equal(summary.result, "evidence_only");
    assert.equal(summary.runId, graph.runId);
    assert.equal(summary.hash, graph.hash);
    const facts = rows("run.fact");
    assert(facts.every(isRunFact));
    assert.equal(facts.length, 12);
    assert(
      facts.every(
        (row, i) =>
          row.index === i + 1 &&
          row.runId === graph.runId &&
          row.hash === graph.hash &&
          row.revisionId === graph.revisionId,
      ),
    );
    assert.equal(facts[0].state, "started");
    assert.equal(facts[11].state, "completed");
    assert.equal(facts[5].detail, "retry_requested");
    const bound = facts.filter((f) => f.state === "bound");
    assert.equal(new Set(bound.map((f) => f.nativeThread)).size, 3);
    if (delegation !== "native")
      assert.deepEqual(bound.map((f) => f.nativeTurn).sort(), [
        "guard-1",
        "guard-2",
        "notify-1",
      ]);
    assert(
      bound.every(
        (f) =>
          f.model === plan.revision.author &&
          (delegation === "native" ||
            f.nativeTurn === `${f.stepId}-${f.attempt}`),
      ),
    );
    const steering = rows("attempt.steering");
    if (!delegation) {
      const original = bound.find((f) => f.nativeTurn === "guard-1");
      assert(original && steering.every(isSteeringReceipt));
      assert.deepEqual(
        steering.map((s) => s.status),
        ["pending", "accepted"],
      );
      assert(steering.every((s) => matchesSteering(original, s)));
      assert(!JSON.stringify(log).includes("CHECK_ONLY_GUARD"));
    } else assert.equal(steering.length, 0);
    if (delegation) {
      const start = only("turn.started");
      const turn = log.find((row) => row.type === "turn.started")?.turn_id;
      assert(
        record(start) &&
          start.source === "native" &&
          start.model === plan.revision.author &&
          typeof start.nativeThread === "string" &&
          typeof turn === "string",
      );
      assert.equal(rows("turn.completed").length, 1);
      assert.equal(
        new Set([start.nativeThread, ...bound.map((f) => f.nativeThread)]).size,
        4,
      );
      assert.equal(new Set([turn, ...bound.map((f) => f.nativeTurn)]).size, 4);
      const seen = new Map<string, number>();
      for (const o of rows("agent.observed")) {
        assert(isObservation(o) && o.kind === "usage");
        const origin = o.origin;
        if (!origin) {
          assert(
            o.nativeThread === start.nativeThread && o.nativeTurn === turn,
          );
        } else {
          const f = bound.find(
            (f) => f.stepId === origin.stepId && f.attempt === origin.attempt,
          );
          assert(
            f &&
              f.runId === origin.runId &&
              f.nativeThread === o.nativeThread &&
              f.nativeTurn === o.nativeTurn &&
              origin.thread === o.nativeThread &&
              origin.turn === o.nativeTurn,
          );
        }
        const key = origin ? `${origin.stepId}-${origin.attempt}` : "planner";
        seen.set(key, (seen.get(key) ?? 0) + 1);
      }
      for (const key of ["planner", "guard-2", "notify-1"])
        assert(seen.has(key));
      if (delegation === "fixture")
        assert(!seen.has("guard-1") && seen.get("notify-1") === 2);
      console.log(delegation, "usage samples", Object.fromEntries(seen));
    }
    assert.equal(graph.nodes.length, 2);
    for (const id of ["guard", "notify"]) {
      const item: WorkflowGraph["nodes"][number] | undefined = graph.nodes.find(
        (node) => node.stepId === id,
      );
      assert(item);
      const states = facts
        .filter((f) => f.stepId === id)
        .map((f) => f.state)
        .join();
      assert.equal(
        states,
        id === "guard"
          ? "dispatch,bound,stopping,retry,dispatch,bound,succeeded"
          : "dispatch,bound,succeeded",
      );
      const retry: RunFact | undefined = facts.find((f) => f.state === "retry");
      assert(retry?.stepId === "guard" && retry.attempt === 1);
      assert.deepEqual(item.retries, id === "guard" ? [retry.index] : []);
      assert.equal(facts[item.evidence - 1].stepId, id);
      assert.equal(facts[item.evidence - 1].state, "succeeded");
      assert.equal(facts[item.evidence - 1].attempt, id === "guard" ? 2 : 1);
    }
    console.log("intervention verified", {
      events: log.length,
      facts: facts.length,
      steering: steering.length,
      attempts: bound.length,
      retries: 1,
      groups: 1,
      turns: 1,
    });
  } finally {
    db.close();
  }
}
