import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  isCoraxEvent,
  isImplementation,
  isWorkflowGraph,
  reportModes,
  type PlanStep,
} from "@corax/protocol";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import { approvedSteps } from "./fixtures/approved-check.js";
import {
  FakeCodex,
  openFixture,
  sendCommand,
  startFixture,
  waitForMessage,
} from "./fixtures/runner-server.js";

const create: PlanStep = {
  stepId: "create",
  title: "create",
  description: "create fixture",
  dependsOn: [],
  executorProfileId: "codex",
  allowedCapabilities: ["create"],
  workspaceScope: ["task.ts"],
  expectedArtifacts: ["task.ts"],
  acceptanceCriteria: ["file created"],
  timeout: 5,
  retryPolicy: { maxRetries: 0 },
};
const follow: PlanStep = {
  ...create,
  stepId: "review",
  title: "review",
  description: "review outcome",
  dependsOn: [create.stepId],
  allowedCapabilities: ["read"],
  workspaceScope: [],
  expectedArtifacts: [],
  acceptanceCriteria: ["reviewed"],
};
const source = "function run() { return privateMarker(); }";

for (const report of reportModes)
  for (const status of ["completed", "failed", "cancelled", "interrupted"])
    test(
      `${report}: approved creation followed by ${status} and cold replay`,
      { timeout: 10000 },
      async (t) => {
        let store!: SqliteStore;
        const capture = (s: SqliteStore) => {
          store = s;
        };
        const f = await openFixture(capture);
        t.after(() => f.close());
        const scope = await approvedSteps(f, store, report, [create, follow]);
        const { sessionId } = scope;
        const prompts: string[] = [];
        let workers = 0;
        f.codex.generateCandidate = async (prompt, _, signal, bind) => {
          if (!bind) {
            prompts.push(prompt);
            return JSON.stringify({
              result: "evidence_only",
              summary: "observed",
            });
          }
          workers++;
          bind({
            nativeThread: `worker-${workers}`,
            nativeTurn: `turn-${workers}`,
          });
          if (workers === 1)
            return JSON.stringify({
              summary: "created",
              files: [{ path: "task.ts", text: source }],
            });
          if (status === "failed") throw new Error("fixture_failure");
          if (status !== "completed") {
            await new Promise<void>((resolve) =>
              signal.addEventListener("abort", () => resolve(), { once: true }),
            );
            signal.throwIfAborted();
          }
          return JSON.stringify({ summary: "reviewed", files: [] });
        };
        const shouldAsk =
          report !== "manual" &&
          (status === "completed" || status === "failed");
        const stopping = status === "cancelled" || status === "interrupted";
        const ready = waitForMessage(f.socket, (m) => {
          const e = m.event;
          if (!isCoraxEvent(e)) return false;
          return stopping
            ? e.type === "run.fact" && e.payload.nativeThread === "worker-2"
            : e.type === (shouldAsk ? "workflow.assessed" : "workflow.graph");
        });
        assert(
          (await sendCommand(f, "run", { ...scope, type: "run.start" })).ok,
        );
        await ready;
        assert.equal(
          readFileSync(join(f.workspace, "task.ts"), "utf8"),
          source,
        );
        if (status === "cancelled") {
          const terminal = waitForMessage(
            f.socket,
            (m) => isCoraxEvent(m.event) && m.event.type === "workflow.graph",
          );
          assert(
            (await sendCommand(f, "cancel", { ...scope, type: "run.cancel" }))
              .ok,
          );
          await terminal;
        }
        await f.stopRunner();
        const codex = new FakeCodex();
        let replayCalls = 0;
        codex.generateCandidate = async () => {
          replayCalls++;
          throw new Error("unexpected_replay");
        };
        const reopened = await startFixture(
          f.projectRoot,
          f.workspace,
          "dev-report-changes",
          capture,
          undefined,
          codex,
        );
        try {
          const events = () => store.listEvents(sessionId, 0).events;
          const before = events();
          assert(
            (
              await sendCommand(reopened, "replay", {
                type: "session.replay",
                sessionId,
                lastSeq: 0,
              })
            ).ok,
          );
          assert.deepEqual(events(), before);
          const graphs = before.map((e) => e.payload).filter(isWorkflowGraph);
          assert.equal(graphs.length, 1);
          assert.equal(graphs[0].status, status);
          assert.deepEqual(
            graphs[0].artifacts.map((a) => [a.action, a.file]),
            [["created", "task.ts"]],
          );
          const reports = before.map((e) => e.payload).filter(isImplementation);
          assert.deepEqual(
            reports.map((r) => [r.status, r.changes]),
            report === "manual" ? [] : [[status, 1]],
          );
          const opinions = before.filter((e) => e.type === "workflow.assessed");
          assert.deepEqual(
            opinions.map((e) => e.payload.result),
            shouldAsk
              ? [status === "completed" ? "evidence_only" : "needs_review"]
              : [],
          );
          assert.equal(prompts.length, Number(shouldAsk));
          assert.doesNotMatch(prompts.join(""), /privateMarker|task\.ts/);
          assert.equal(workers, 2);
          assert.equal(replayCalls, 0);
          assert.equal(codex.turnStarts, 0);
          assert.deepEqual(readdirSync(f.workspace).sort(), [
            ".corax",
            "task.ts",
          ]);
        } finally {
          await reopened.stopRunner();
        }
      },
    );

test("changes skips automatic diagrams when the whole run has no file changes", async (t) => {
  let store!: SqliteStore;
  const f = await openFixture((current) => {
    store = current;
  });
  t.after(() => f.close());
  const readOnly: PlanStep = {
    stepId: "read-only",
    title: "read only",
    description: "inspect without changing files",
    dependsOn: [],
    executorProfileId: "codex",
    allowedCapabilities: ["read"],
    workspaceScope: [],
    expectedArtifacts: [],
    acceptanceCriteria: ["inspect"],
    timeout: 5,
    retryPolicy: { maxRetries: 0 },
  };
  const scope = await approvedSteps(f, store, "changes", [readOnly]);
  let workers = 0;
  f.codex.generateCandidate = async (_prompt, _model, signal, bind) => {
    signal.throwIfAborted();
    if (!bind)
      return JSON.stringify({ result: "evidence_only", summary: "observed" });
    workers++;
    bind({ nativeThread: `worker-${workers}`, nativeTurn: `turn-${workers}` });
    return JSON.stringify({ summary: "checked", files: [] });
  };
  const terminal = waitForMessage(f.socket, (m) => {
    return isCoraxEvent(m.event) && m.event.type === "workflow.graph";
  });
  assert((await sendCommand(f, "run", { ...scope, type: "run.start" })).ok);
  await terminal;

  const events = store.listEvents(scope.sessionId, 0).events;
  const graphs = events.map((event) => event.payload).filter(isWorkflowGraph);
  assert.equal(graphs.length, 1);
  assert.equal(graphs[0]?.artifacts.length, 0);
  assert.equal(
    events.filter((event) => event.type === "diagram.created").length,
    0,
  );
  assert.equal(
    events.map((event) => event.payload).filter(isImplementation).length,
    0,
  );
  assert.equal(workers, 1);
  assert.deepEqual(readdirSync(f.workspace).sort(), [".corax"]);
});
