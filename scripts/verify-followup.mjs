// Cross-check persisted Runner output against the real desktop reducer. No
// production module imports another app and the only model is a test double.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { delegationIntent, isCoraxEvent } from "@corax/protocol";
import {
  setup,
  verify,
  write,
} from "../apps/runner/test/fixtures/executor-choice.ts";
import { fileDigest } from "../apps/runner/src/persistence/backup.ts";
import { projectWorkflow } from "../apps/runner/src/persistence/workflows.ts";
import {
  conversationReducer,
  initialConversationState,
} from "../apps/desktop-ui/src/app/conversation-reducer.ts";
import { revisionEvidence } from "../apps/desktop-ui/src/features/workbench/workflow-evidence.ts";
import { workflowFollowup } from "../apps/desktop-ui/src/features/workbench/workflow-followup.ts";
import { projectFlow } from "../apps/desktop-ui/src/features/workbench/workflow-projection.ts";
import { translate } from "../apps/desktop-ui/src/i18n/index.ts";

function asset(store, name, suffix) {
  assert(/^(report|backup)-[a-f0-9-]+\.(json|sqlite)$/.test(name));
  const path = join(dirname(store.path), name);
  const receipt = JSON.parse(readFileSync(path + suffix, "utf8"));
  assert(
    receipt.locator === name &&
      receipt.owner === "user_data" &&
      receipt.status === "created" &&
      receipt.sha256 === fileDigest(path),
  );
  return path;
}

function readSnapshot(path, session, graph) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    assert.deepEqual(projectWorkflow(db, session, graph.runId), graph);
    const rows = db
      .prepare("SELECT * FROM event WHERE session_id=? ORDER BY seq")
      .all(session);
    return rows.map((row, i) => ({
      version: 1,
      eventId: row.event_id,
      seq: row.seq,
      previousSessionSeq: rows[i - 1]?.seq ?? 0,
      occurredAt: row.occurred_at,
      sessionId: row.session_id,
      threadId: row.thread_id ?? undefined,
      turnId: row.turn_id ?? undefined,
      itemId: row.item_id ?? undefined,
      type: row.type,
      payload: JSON.parse(row.payload_json),
    }));
  } finally {
    db.close();
  }
}

function previews(events, report) {
  assert(events.every((e) => isCoraxEvent(e)));
  const state = events.reduce(
    (previous, event) =>
      conversationReducer(previous, { type: "runner_event", event }),
    initialConversationState,
  );
  assert.equal(state.plans?.length, 1);
  const view = state.plans[0];
  assert(
    view.review?.decision === "approved" && view.review.hash === report.hash,
  );
  const { facts, graph, issue } = revisionEvidence(state, view);
  assert(!issue && graph && graph.hash === report.hash);
  const flow = projectFlow(view, facts, graph, state.instances);
  return ["zh-CN", "en-US"].map((language) => {
    const t = (key) => translate(language, key);
    const text = workflowFollowup(t, flow);
    assert(text && delegationIntent(text, { mode: "auto" }) === "native");
    const lines = text.split("\n").slice(3);
    assert.equal(lines.length, 4);
    for (const [i, step] of [2, 1].entries()) {
      const node = report.nodes[step - 1];
      const receipt = report.artifacts.find((a) => a.step === step);
      const label = t("followupStep").replace("{number}", String(i + 1));
      const ref = t("followupGraphStep").replace("{number}", String(step));
      assert.equal(
        lines[i * 2],
        `${label} · ${t("run_succeeded")} #${node.evidence} · ${ref}`,
      );
      assert.equal(
        lines[i * 2 + 1],
        `  ${t("workflowAttempt").replace("{number}", "1")} · ${t(`run_${receipt.action}`)} #${receipt.index}`,
      );
      assert(!text.includes(receipt.sha256));
    }
    assert(!text.includes("task.txt"));
    return text;
  });
}

test("approved reverse dependency order maps to the persisted report in both languages", async (t) => {
  const { f, store, sessionId, threadId, calls, propose, run } = await setup(t);
  const revision = await propose("/corax orchestrate build", [verify, write]);
  assert(revision);
  assert.deepEqual(
    revision.draft.steps.map((s) => [
      s.stepId,
      s.dependsOn,
      s.executorProfileId,
      s.workspaceScope,
      s.allowedCapabilities,
      s.retryPolicy.maxRetries,
    ]),
    [
      ["verify", ["write"], "checksum", ["task.txt"], ["read"], 0],
      ["write", [], "main", ["task.txt"], ["create"], 0],
    ],
  );
  assert.deepEqual(await run(), [threadId]);
  assert.deepEqual(readdirSync(f.workspace), ["task.txt"]);
  const output = join(f.workspace, "task.txt");
  assert.equal(readFileSync(output, "utf8"), "main");
  const { events, hasMore } = store.listEvents(sessionId, 0);
  assert(!hasMore);
  const graph = events.find((e) => e.type === "workflow.graph")?.payload;
  assert(graph && graph.hash === revision.hash && graph.status === "completed");
  assert.deepEqual(
    graph.nodes.map((n) => n.stepId),
    ["write", "verify"],
  );
  const json = asset(
    store,
    store.exportReport(sessionId, graph.runId),
    ".receipt",
  );
  const report = JSON.parse(readFileSync(json, "utf8"));
  assert.deepEqual(
    report.nodes.map((n) => [n.step, n.dependsOn]),
    [
      [1, []],
      [2, [1]],
    ],
  );
  assert.deepEqual(
    report.artifacts.map((a) => [a.step, a.action]),
    [
      [1, "created"],
      [2, "verified"],
    ],
  );
  assert(report.artifacts.every((a) => a.sha256 === fileDigest(output)));
  const before = previews(events, report);
  const copy = asset(store, store.backup(), ".json");
  const digest = fileDigest(copy);
  const restored = readSnapshot(copy, sessionId, graph);
  assert.deepEqual(restored, events);
  assert.deepEqual(previews(restored, report), before);
  assert.equal(fileDigest(copy), digest);
  assert.deepEqual(calls, ["main:write"]);
  assert.equal(f.codex.turnStarts, 1);
  assert.equal(store.latestSequence(sessionId), events.at(-1).seq);
  t.diagnostic(
    `events=${events.length} facts=${events.filter((e) => e.type === "run.fact").length} actions=${report.artifacts.map((a) => a.index).join(",")} steps=${report.nodes.map((n) => n.evidence).join(",")}`,
  );
});
