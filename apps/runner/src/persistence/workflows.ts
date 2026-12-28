import type { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import { realpathSync, writeFileSync, renameSync } from "node:fs";
import {
  type WorkflowIssue,
  isRunFact,
  consistentAttempts,
  isWorkflowGraph,
  runEnded,
  type WorkflowGraph,
  type WorkflowNode,
  type WorkflowArtifact,
  type RunFact,
} from "@corax/protocol";
import { comparisonBefore } from "./workflow-diff.js";

import { digest } from "../domain/plan/admission.js";
import { readPlanBefore, InvalidPlanHistory } from "./plan-history.js";
import { text, integer, boundedJson } from "./sqlite-values.js";
import { fileDigest } from "./backup.js";
class InconsistentRun extends Error {}
export function workflowEvent(fact: RunFact, project: () => WorkflowGraph) {
  try {
    return { type: "workflow.graph" as const, payload: project() };
  } catch (error) {
    if (!(
      error instanceof InconsistentRun ||
      error instanceof InvalidPlanHistory ||
      (error instanceof Error &&
        error.message === "persistence_workflow_too_large")
    ))
      throw error;
    const { runId, revisionId, hash } = fact;
    const code =
      error.message === "legacy_plan" ? "legacy_plan" : "graph_inconsistent";
    return {
      type: "workflow.unavailable" as const,
      payload: { runId, revisionId, hash, code } satisfies WorkflowIssue,
    };
  }
}
export function projectWorkflow(
  db: DatabaseSync,
  session: string,
  runId: string,
): WorkflowGraph {
  const events = db
    .prepare(
      `SELECT seq,occurred_at,payload_json FROM event WHERE session_id=? AND type='run.fact' AND json_extract(payload_json,'$.runId')=? ORDER BY seq LIMIT 4097`,
    )
    .all(session, runId)
    .map((row, i) => {
      const f: unknown = JSON.parse(text(row, "payload_json"));
      const time = Date.parse(text(row, "occurred_at"));
      if (
        !isRunFact(f) ||
        f.index !== i + 1 ||
        f.runId !== runId ||
        !Number.isFinite(time)
      )
        throw new InconsistentRun("graph_gap");
      return { f, time, seq: integer(row, "seq") };
    });
  const end = events.at(-1);
  if (
    !end ||
    !runEnded(end.f) ||
    events[0].f.state !== "started" ||
    events.slice(1, -1).some((x) => !x.f.stepId)
  )
    throw new InconsistentRun("graph_terminal");
  const { revisionId, hash } = end.f;
  const view = readPlanBefore(db, session, events[0].seq);
  if (
    !view ||
    view.review?.decision !== "approved" ||
    view.revision.revisionId !== revisionId ||
    view.revision.hash !== hash
  )
    throw new InconsistentRun("graph_scope");
  const rev = view.revision;
  if (!rev.executors) throw new InconsistentRun("legacy_plan");
  const { hash: recordedHash, ...revision } = rev;
  if (digest({ revision, bindings: view.review.bindings }) !== recordedHash)
    throw new InconsistentRun("graph_hash");
  if (
    !consistentAttempts(
      rev.draft.steps,
      events.map(({ f }) => f),
    )
  )
    throw new InconsistentRun("graph_receipt");
  const remaining = new Map(rev.draft.steps.map((s) => [s.stepId, s]));
  const nodes: WorkflowNode[] = [];
  const artifacts: WorkflowArtifact[] = [];
  for (const { f } of events) {
    if (
      f.hash !== hash ||
      f.revisionId !== revisionId ||
      (f.stepId && !remaining.has(f.stepId))
    )
      throw new InconsistentRun("graph_scope");
    if (f.file && f.sha256 && f.stepId) {
      const step = remaining.get(f.stepId)!;
      const allowed =
        f.state === "verified"
          ? f.harness === "checksum" &&
            step.allowedCapabilities.includes("read") &&
            step.workspaceScope.includes(f.file) &&
            !step.expectedArtifacts.includes(f.file)
          : step.allowedCapabilities.includes("create") &&
            step.expectedArtifacts.includes(f.file) &&
            step.workspaceScope.includes(f.file);
      if (!allowed) throw new InconsistentRun("graph_scope");
      const action =
        f.state === "verified"
          ? "verified"
          : f.state === "created"
            ? "created"
            : "unconfirmed";
      const item = {
        stepId: f.stepId,
        file: f.file,
        sha256: f.sha256,
        index: f.index,
        action,
      } as WorkflowArtifact;
      const prior = artifacts.findIndex(
        (a) =>
          a.file === f.file &&
          a.stepId === f.stepId &&
          a.action === "unconfirmed",
      );
      if (action === "created") {
        if (prior < 0 || artifacts[prior].sha256 !== f.sha256)
          throw new InconsistentRun("graph_receipt");
        artifacts[prior] = item;
      } else artifacts.push(item);
    }
  }
  while (remaining.size) {
    const step = [...remaining.values()].find((s) =>
      s.dependsOn.every((id) => !remaining.has(id)),
    );
    if (!step) throw new InconsistentRun("graph_cycle");
    remaining.delete(step.stepId);
    const { stepId, title, description, dependsOn } = step;
    const facts = events.filter((x) => x.f.stepId === stepId);
    const last = facts.at(-1);
    const f = last?.f;
    const profile = rev.executors?.find((x) => x.id === step.executorProfileId);
    if (
      !profile ||
      facts.some(
        (x) =>
          x.f.model !== profile.model ||
          x.f.harness !== profile.harness ||
          (x.f.state !== "created" &&
            (x.f.identity ?? "unknown") !== profile.version),
      )
    )
      throw new InconsistentRun("graph_model");
    const state = !f
      ? "skipped"
      : f.state === "succeeded" ||
          f.state === "failed" ||
          f.state === "cancelled"
        ? f.state
        : "interrupted";
    if (state === "succeeded") {
      const expected =
        profile.harness === "checksum"
          ? step.workspaceScope
          : step.expectedArtifacts;
      const action = profile.harness === "checksum" ? "verified" : "created";
      if (
        expected.some(
          (file) =>
            !artifacts.some(
              (a) =>
                a.stepId === stepId && a.file === file && a.action === action,
            ),
        )
      )
        throw new InconsistentRun("graph_receipt");
    }
    nodes.push({
      stepId,
      title,
      description,
      dependsOn,
      model: profile.model,
      harness: profile.harness,
      state,
      ms: last
        ? Math.max(
            0,
            (state === "interrupted" ? end.time : last.time) - facts[0].time,
          )
        : 0,
      retries: facts.filter((x) => x.f.state === "retry").map((x) => x.f.index),
      evidence: f?.index ?? 0,
      error: state === "failed" ? (f?.detail ?? "step_failed") : null,
    });
  }
  const graph = {
    runId,
    revisionId,
    hash,
    status: end.f.state,
    nodes,
    artifacts,
    generatedAt: new Date(end.time).toISOString(),
    ...comparisonBefore(db, session, events[0].seq, { nodes, artifacts }),
    changes: rev.changes,
    commands: [],
    tests: [],
  };
  if (
    !isWorkflowGraph(graph) ||
    (graph.status === "completed" && nodes.some((x) => x.state !== "succeeded"))
  )
    throw new InconsistentRun("graph_invalid");
  boundedJson(graph, "workflow");
  return graph;
}
export function terminal(payload: unknown): payload is RunFact {
  return isRunFact(payload) && runEnded(payload);
}
export function publicReport(g: WorkflowGraph) {
  const index = (id: string) => g.nodes.findIndex((n) => n.stepId === id) + 1;
  return {
    format: "corax/1",
    run: g.runId,
    revision: g.revisionId,
    hash: g.hash,
    status: g.status,
    generatedAt: g.generatedAt,
    nodes: g.nodes.map((n) => ({
      step: index(n.stepId),
      dependsOn: n.dependsOn.map(index),
      harness: ["api", "codex", "checksum"].includes(n.harness)
        ? n.harness
        : "other",
      state: n.state,
      ms: n.ms,
      retries: n.retries,
      evidence: n.evidence,
    })),
    artifacts: g.artifacts.map((a) => ({
      step: index(a.stepId),
      action: a.action,
      index: a.index,
      sha256: a.sha256,
    })),
    commands: [],
    tests: [],
  };
}
export function exportReport(
  db: DatabaseSync,
  path: string,
  session: string,
  run: string,
) {
  const row = db
    .prepare(
      `SELECT payload_json FROM event WHERE session_id=? AND type='workflow.graph' AND json_extract(payload_json,'$.runId')=?`,
    )
    .get(session, run);
  const g: unknown = row && JSON.parse(text(row, "payload_json"));
  if (
    !isWorkflowGraph(g) ||
    JSON.stringify(g) !== JSON.stringify(projectWorkflow(db, session, run))
  )
    throw new Error("invalid_report");
  return writeReport(path, "json", JSON.stringify(publicReport(g), null, 2));
}
export function writeReport(
  path: string,
  format: "json" | "mmd" | "svg",
  body: string,
  readDigest = fileDigest,
) {
  const dir = dirname(path);
  if (realpathSync(dir) !== dir) throw new Error("invalid_directory");
  const name = `report-${randomUUID()}.${format}`,
    file = join(dir, name),
    receipt = file + ".receipt";
  const intent = {
    owner: "user_data",
    assetType: "run_report",
    locator: name,
    createdAt: new Date().toISOString(),
    cleanupPolicy: "retain_until_user_data_delete",
    secretBearing: false,
  };
  const opts = { flag: "wx", mode: 0o600 } as const;
  const finish = (
    result: { status: "failed" } | { status: "created"; sha256: string },
  ) => {
    writeFileSync(
      receipt + ".tmp",
      JSON.stringify({ ...intent, ...result }),
      opts,
    );
    renameSync(receipt + ".tmp", receipt);
  };
  writeFileSync(
    receipt,
    JSON.stringify({ ...intent, status: "planned" }),
    opts,
  );
  try {
    writeFileSync(file, body, opts);
    const sha256 = readDigest(file);
    if (sha256 !== createHash("sha256").update(body).digest("hex"))
      throw new Error("report_mismatch");
    finish({ status: "created", sha256 });
    return name;
  } catch (error) {
    try {
      finish({ status: "failed" });
    } catch {
      // Keep the intent and any conflicting file for inspection. Never unlink by name.
    }
    throw error;
  }
}
