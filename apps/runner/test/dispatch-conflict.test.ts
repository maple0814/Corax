import { fixtureLink } from "./fixtures/filesystem-link.js";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { isCoraxEvent, isRunFact, type PlanStep } from "@corax/protocol";
import { setup, write } from "./fixtures/executor-choice.js";
import { sendCommand, waitForMessage } from "./fixtures/runner-server.js";

async function project(t: TestContext) {
  const { f, store, port, propose, sessionId, threadId, calls } =
    await setup(t);
  const done = (id: string, type: string) =>
    waitForMessage(
      f.socket,
      (m) =>
        isCoraxEvent(m.event) &&
        m.event.sessionId === id &&
        m.event.type === type,
    );
  const facts = (id: string) =>
    store
      .listEvents(id, 0)
      .events.filter((e) => e.type === "run.fact")
      .map((e) => e.payload)
      .filter(isRunFact);
  const path = (name: string) => join(f.workspace, name);
  async function approve(second = false, step: PlanStep = write) {
    let id = sessionId;
    if (second) {
      const other = await sendCommand(f, "second", { type: "session.create" });
      assert(other.sessionId && other.threadId && other.threadId !== threadId);
      id = other.sessionId;
      const { turnId } = await sendCommand(f, "other-plan", {
        type: "turn.send",
        sessionId: id,
        text: "@codex create",
      });
      assert(turnId);
      const completed = done(id, "turn.completed");
      f.codex.emitNotification("item/agentMessage/delta", {
        threadId: other.threadId,
        turnId,
        itemId: "i",
        delta: JSON.stringify({ summary: "other", risks: [], steps: [step] }),
      });
      f.codex.emitNotification("turn/completed", {
        threadId: other.threadId,
        turn: { id: turnId, status: "completed" },
      });
      await completed;
    } else await propose("@codex create", [step]);
    const { revisionId, hash } = store.latestPlan(id)!.revision;
    const scope = { sessionId: id, revisionId, hash };
    assert(
      (
        await sendCommand(f, "approve-" + id, {
          ...scope,
          type: "plan.review",
          decision: "approved",
        })
      ).ok,
    );
    const start = async () =>
      assert(
        (await sendCommand(f, "start-" + id, { ...scope, type: "run.start" }))
          .ok,
      );
    const finished = () => done(id, "workflow.graph");
    const graph = () => store.workflow(id, facts(id)[0].runId);
    const noRetry = async () => {
      assert.equal(
        (await sendCommand(f, "repeat-" + id, { ...scope, type: "run.start" }))
          .error?.code,
        "run_refused",
      );
      assert.equal(
        (
          await sendCommand(f, "retry-" + id, {
            ...scope,
            type: "attempt.retry",
            stepId: step.stepId,
            attempt: 1,
            runId: graph().runId,
          })
        ).error?.code,
        "run_refused",
      );
    };
    return { start, finished, graph, noRetry, facts: () => facts(id) };
  }
  return { f, port, calls, approve, path };
}

test("two groups competing for the same create: only the first reaches the model and records an intent", async (t) => {
  const { f, port, calls, approve, path } = await project(t);
  const first = await approve();
  const second = await approve(true);
  const candidate = port.generateCandidate!;
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });
  port.generateCandidate = async (...args) => {
    const output = await candidate(...args);
    await gate;
    return output;
  };
  const completed = Promise.all([first.finished(), second.finished()]);
  try {
    await first.start();
    await second.start();
    assert.deepEqual(calls, ["default:write"]);
    assert.deepEqual(
      second.facts().map((e) => e.state),
      ["started"],
    );
    assert.deepEqual(readdirSync(f.workspace), [".corax"]);
  } finally {
    release();
  }
  await completed;
  assert.deepEqual(
    first.graph().artifacts.map((a) => a.action),
    ["created"],
  );
  assert.equal(first.graph().status, "completed");
  assert.equal(second.graph().nodes[0].error, "target_exists");
  await second.noRetry();
  assert.deepEqual(calls, ["default:write"]);
  assert.equal(f.codex.turnStarts, 2);
  assert.deepEqual(
    second.facts().map((e) => e.state),
    ["started", "failed", "failed"],
  );
  assert.deepEqual(second.graph().artifacts, []);
  assert.deepEqual(readdirSync(f.workspace).sort(), [".corax", "task.txt"]);
  assert.equal(readFileSync(path("task.txt"), "utf8"), "default");
});

for (const when of ["before", "return", "directory", "broken-link", "input"])
  test(
    "multi-file create stops before the first intent: " + when,
    async (t) => {
      const { f, port, calls, approve, path } = await project(t);
      const outputs = ["task.txt", "occupied.txt"];
      writeFileSync(path("source.txt"), "original");
      const run = await approve(false, {
        ...write,
        expectedArtifacts: outputs,
        workspaceScope: ["source.txt", ...outputs],
        allowedCapabilities: ["read", "create"],
        retryPolicy: { maxRetries: 2 },
      });
      const conflict = () =>
        writeFileSync(path("occupied.txt"), "user content");
      if (when === "before") conflict();
      if (when === "directory") mkdirSync(path("occupied.txt"));
      if (when === "broken-link")
        fixtureLink("missing.txt", path("occupied.txt"));
      const candidate = port.generateCandidate!;
      port.generateCandidate = async (...args) => {
        const result = await candidate(...args);
        if (when === "return") conflict();
        if (when === "input") writeFileSync(path("source.txt"), "modified");
        return result;
      };
      const complete = run.finished();
      await run.start();
      await complete;
      await run.noRetry();
      const received = when === "return" || when === "input";
      const graph = run.graph();
      assert.equal(
        graph.nodes[0].error,
        when === "input" ? "input_changed" : "target_exists",
      );
      assert.equal(graph.status, "failed");
      assert.deepEqual(
        readdirSync(f.workspace).sort(),
        when === "input"
          ? [".corax", "source.txt"]
          : [".corax", "occupied.txt", "source.txt"],
      );
      assert.deepEqual(calls, received ? ["default:write"] : []);
      assert.equal(f.codex.turnStarts, 1);
      assert.deepEqual(
        run.facts().map((x) => x.state),
        [
          "started",
          ...(received ? ["dispatch", "bound"] : []),
          "failed",
          "failed",
        ],
      );
      assert.deepEqual(graph.artifacts, []);
      assert.equal(
        readFileSync(path("source.txt"), "utf8"),
        when === "input" ? "modified" : "original",
      );
      if (when === "directory")
        assert(lstatSync(path("occupied.txt")).isDirectory());
      else if (when === "broken-link")
        assert(lstatSync(path("occupied.txt")).isSymbolicLink());
      else if (when !== "input")
        assert.equal(
          readFileSync(path("occupied.txt"), "utf8"),
          "user content",
        );
    },
  );

for (const mode of ["independent", "main", "rejected", "hash", "scope"])
  test(`no dispatch, fallback or write after review: ${mode}`, async (t) => {
    const { f, port, calls, store, sessionId, propose } = await setup(t);
    const main = mode === "main";
    const revision = await propose(
      main ? "/corax orchestrate build" : "@codex build",
      [write],
    );
    assert(revision);
    const scope = {
      sessionId,
      revisionId: revision.revisionId,
      hash: revision.hash,
    };
    const review = {
      ...scope,
      type: "plan.review" as const,
      decision:
        mode === "rejected" ? ("rejected" as const) : ("approved" as const),
    };
    assert((await sendCommand(f, "decision", review)).ok);
    if (mode === "independent") delete port.generateCandidate;
    if (main) delete port.generateInThread;
    if (mode === "hash") scope.hash = "f".repeat(64);
    if (mode === "scope") {
      const read = store.latestPlan.bind(store);
      store.latestPlan = (id) => {
        const plan = read(id)!;
        const step = plan.revision.draft.steps[0];
        step.workspaceScope = ["../outside.txt"];
        step.expectedArtifacts = ["../outside.txt"];
        return plan;
      };
    }
    const start = { ...scope, type: "run.start" as const };
    for (const request of ["first", "repeat"])
      assert.equal(
        (await sendCommand(f, request, start)).error?.code,
        "run_refused",
      );
    if (mode === "rejected")
      assert.equal(
        (await sendCommand(f, "reverse", { ...review, decision: "approved" }))
          .error?.code,
        "stale_review",
      );
    assert.equal(
      (
        await sendCommand(f, "retry", {
          ...scope,
          type: "attempt.retry",
          stepId: write.stepId,
          attempt: 1,
          runId: "unstarted",
        })
      ).error?.code,
      "run_refused",
    );
    assert(!store.hasRun(sessionId, revision.revisionId));
    assert.deepEqual(calls, []);
    assert.equal(f.codex.turnStarts, 1);
    assert.deepEqual(readdirSync(f.workspace), [".corax"]);
    assert(!readdirSync(f.projectRoot).includes("outside.txt"));
  });
