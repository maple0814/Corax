import { fixtureLink } from "./fixtures/filesystem-link.js";
import test from "node:test";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import {
  readFileSync,
  writeFileSync,
  linkSync,
  mkdtempSync,
  rmSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import {
  emptyManagedSettings,
  isRunFact,
  type PlanStep,
} from "@corax/protocol";
import { Scheduler } from "../src/orchestration/scheduler.js";
import { deepSeek, textHarness, decodeOutput } from "../src/harness/text.js";
import { Retryable } from "../src/harness/worker.js";
import { ApprovedFiles } from "../src/workspace/approved-files.js";
import type { SqliteStore } from "../src/persistence/sqlite-store.js";
import {
  openFixture,
  sendCommand,
  waitForMessage,
} from "./fixtures/runner-server.js";
const step: PlanStep = {
  stepId: "write",
  title: "create",
  description: "hello",
  dependsOn: [],
  executorProfileId: "codex",
  allowedCapabilities: ["create"],
  workspaceScope: ["greeting.txt"],
  expectedArtifacts: ["greeting.txt"],
  acceptanceCriteria: ["hello"],
  timeout: 5,
  retryPolicy: { maxRetries: 1 },
};
const output = {
  summary: "done",
  files: [{ path: "greeting.txt", text: "hello" }],
};
for (const mode of [
  "success",
  "exists",
  "cancel",
  "timeout",
  "managed-change",
  "tamper",
  "recovery",
] as const)
  test("execution / " + mode, async (t) => {
    let store!: SqliteStore;
    const f = await openFixture((s) => {
      store = s;
    });
    t.after(() => f.close());
    f.codex.models = [
      { id: "test", name: "Test", efforts: [], isDefault: true },
      { id: "another", name: "Another", efforts: [], isDefault: false },
    ];
    const source = join(f.workspace, "input.txt");
    const originals = ["第一版", "second version"];
    if (mode === "success") writeFileSync(source, originals[0]);
    let calls = 0;
    f.codex.generateCandidate = async (prompt, model, signal) => {
      calls++;
      assert(!prompt.includes("SECRET_HISTORY"));
      assert.equal(model, "test");
      if (mode === "success") {
        assert(prompt.includes(originals[calls - 1]));
        if (calls === 1) writeFileSync(source, originals[1]);
      }
      if (mode === "timeout" || mode === "cancel")
        await wait(15000, undefined, { signal });
      if (calls === 1) throw new Retryable();
      return JSON.stringify(output);
    };
    const { sessionId, threadId } = await sendCommand(f, "create", {
      type: "session.create",
    });
    assert(sessionId && threadId);
    const setProfile = (revision: number) =>
      sendCommand(f, "profile-" + revision, {
        type: "provider.manage",
        action: "managed",
        settings: {
          ...emptyManagedSettings(),
          revision,
          profiles: [
            {
              id: "6505d405-3e6d-4190-b12a-e03ac3af5890",
              name: "Project",
              enabled: true,
              target: "test",
              requireApproval: true,
              readOnlyWorkflows: revision > 0,
              idleSeconds: 60,
              disabledMcp: [],
            },
          ],
        },
      });
    if (mode === "managed-change") assert((await setProfile(0)).ok);
    if (mode === "success") {
      const unknown = await sendCommand(f, "missing", {
        type: "turn.send",
        sessionId,
        text: "/corax orchestrate task",
        executor: "not-registered",
      });
      assert.equal(unknown.error?.code, "model_not_available");
      assert.equal(f.codex.turnStarts, 0);
      assert.equal(calls, 0);
    }
    const { turnId } = await sendCommand(f, "send", {
      type: "turn.send",
      sessionId,
      text: "/corax orchestrate SECRET_HISTORY",
    });
    const done = waitForMessage(
      f.socket,
      (m) => (m.event as { type: string })?.type === "turn.completed",
    );
    const draft = {
      summary: "greeting",
      risks: [],
      steps: [
        mode === "success"
          ? {
              ...step,
              workspaceScope: ["input.txt", "greeting.txt"],
              allowedCapabilities: ["read", "create"],
            }
          : step,
        {
          ...step,
          stepId: "check",
          executorProfileId: "checksum",
          allowedCapabilities: ["read"],
          expectedArtifacts: [],
          dependsOn: ["write"],
        },
      ],
    };
    f.codex.emitNotification("item/agentMessage/delta", {
      threadId,
      turnId,
      itemId: "i",
      delta: JSON.stringify(draft),
    });
    f.codex.emitNotification("turn/completed", {
      threadId,
      turn: { id: turnId, status: "completed" },
    });
    await done;
    const { hash, revisionId } = store.latestPlan(sessionId)!.revision;
    const cmd = { type: "run.start", sessionId, revisionId, hash } as const;
    assert(!(await sendCommand(f, "premature", cmd)).ok);
    assert(!store.hasRun(sessionId, revisionId));
    assert(
      (
        await sendCommand(f, "review", {
          ...cmd,
          type: "plan.review",
          decision: "approved",
        })
      ).ok,
    );
    assert(
      !(await sendCommand(f, "wrong", { ...cmd, hash: "0".repeat(64) })).ok,
    );
    assert.equal(calls, 0);
    if (mode === "managed-change") {
      const snapshot = store
        .latestPlan(sessionId)!
        .revision.executors!.find((e) => e.id === "codex")!.managed;
      assert.equal(snapshot?.profile?.name, "Project");
      assert.equal(snapshot?.revision, 1);
      assert((await setProfile(1)).ok);
      assert(!(await sendCommand(f, "changed", cmd)).ok);
      assert.equal(calls, 0);
      assert(!store.hasRun(sessionId, revisionId));
      assert.equal(snapshot.profile.readOnlyWorkflows, false);
      return;
    }
    if (mode === "success") {
      f.codex.failStartTurn = "rpc_reject";
      const refused = await sendCommand(f, "new-plan", {
        type: "turn.send",
        sessionId,
        text: "/corax orchestrate new",
        executor: "another",
      });
      assert(!refused.ok);
      f.codex.failStartTurn = undefined;
      assert.equal(
        store.latestPlan(sessionId)?.revision.revisionId,
        revisionId,
      );
    }
    const file = join(f.workspace, "greeting.txt");
    if (mode === "exists") writeFileSync(file, "original");
    const facts = () =>
      store
        .listEvents(sessionId, 0)
        .events.filter((e) => e.type === "run.fact")
        .map((e) => e.payload)
        .filter(isRunFact);
    if (mode === "recovery") {
      store.appendEvent({
        version: 1,
        seq: store.latestSequence() + 1,
        sessionId,
        threadId,
        eventId: "crash",
        type: "run.fact",
        occurredAt: new Date().toISOString(),
        payload: {
          runId: "crashed",
          revisionId,
          hash,
          index: 1,
          state: "started",
        },
      });
      store.recoverInterrupted();
      store.recoverInterrupted();
      assert.equal(
        store
          .listEvents(sessionId, 0)
          .events.filter((e) => e.type === "workflow.graph").length,
        1,
      );
      assert.equal(store.workflow(sessionId, "crashed").status, "interrupted");
      assert.deepEqual(
        facts().map((x) => x.state),
        ["started", "interrupted"],
      );
      assert.equal(calls, 0);
      return;
    }
    if (mode === "tamper") {
      const original = store.latestPlan.bind(store);
      store.latestPlan = (id) => {
        const view = original(id)!;
        view.revision.draft.steps[0].workspaceScope = ["other.txt"];
        return view;
      };
      assert(!(await sendCommand(f, "tamper", cmd)).ok);
      assert.equal(calls, 0);
      return;
    }
    const started = await sendCommand(f, "start", cmd);
    assert(started.ok);
    if (mode === "cancel") {
      const status = await sendCommand(f, "running-status", {
        type: "session.status",
        sessionId,
      });
      assert.equal(status.runtime?.backgroundTasks, 1);
      assert.equal(status.runtime?.reclaim, "deferred");
      assert((await sendCommand(f, "stop", { ...cmd, type: "run.cancel" })).ok);
    }
    if (mode === "success") {
      assert.deepEqual(await sendCommand(f, "start", cmd), started);
    } else {
      assert(!(await sendCommand(f, "repeat", cmd)).ok);
    }
    for (let i = 0; i < 650; i++) {
      const last = facts().at(-1);
      if (last && !last.stepId && last.state !== "started") break;
      await wait(10);
    }
    const graphs = () =>
      store
        .listEvents(sessionId, 0)
        .events.filter((e) => e.type === "workflow.graph");
    assert.equal(graphs().length, 1);
    if (mode === "cancel") {
      const status = await sendCommand(f, "cancelled-status", {
        type: "session.status",
        sessionId,
      });
      assert.equal(status.runtime?.backgroundTasks, 0);
      assert.equal(status.runtime?.reclaim, "ready");
    }
    const graph = store.workflow(sessionId, String(graphs()[0].payload.runId));
    assert.deepEqual(graphs()[0].payload, graph);
    assert.equal(graph.nodes.length, 2);
    assert.deepEqual(graph.nodes[1].dependsOn, ["write"]);
    const list = facts();
    assert.deepEqual(
      list.map((f) => f.index),
      list.map((_, i) => i + 1),
    );
    assert.equal(
      list.at(-1)?.state,
      mode === "success"
        ? "completed"
        : mode === "cancel"
          ? "cancelled"
          : "failed",
    );
    if (mode === "success") {
      assert.deepEqual(
        list.map((f) => f.state),
        [
          "started",
          "dispatch",
          "retry",
          "dispatch",
          "intent",
          "created",
          "succeeded",
          "dispatch",
          "verified",
          "succeeded",
          "completed",
        ],
      );
      assert.equal(list.filter((f) => f.state === "created").length, 1);
      const receipt = (file: string, text: string) => ({
        file,
        bytes: Buffer.byteLength(text),
        sha256: createHash("sha256").update(text).digest("hex"),
      });
      const expected = [
        ...originals.map((text) => [receipt("input.txt", text)]),
        [receipt("greeting.txt", "hello")],
      ];
      writeFileSync(source, "after completion");
      assert.deepEqual(
        facts()
          .filter((f) => f.state === "dispatch")
          .map((f) => f.inputs),
        expected,
      );
      assert(!JSON.stringify(facts()).includes(originals[0]));
      assert(!JSON.stringify(facts()).includes(originals[1]));
      assert.equal(graph.artifacts.length, 2);
      assert.deepEqual(graph.nodes[0].retries, [3]);
      const name = store.exportReport(sessionId, graph.runId);
      const report = readFileSync(join(store.path, "..", name), "utf8");
      assert(
        !report.includes("greeting.txt") &&
          !report.includes("input.txt") &&
          !report.includes(expected[0][0].sha256) &&
          !report.includes("SECRET_HISTORY") &&
          !report.includes(f.workspace),
      );
      assert.throws(() => store.exportReport("other", graph.runId));
      assert.equal(readFileSync(file, "utf8"), "hello");
      assert.equal(list[5].sha256, list[8].sha256);
    }
    if (mode === "exists") assert.equal(readFileSync(file, "utf8"), "original");
    if (mode === "timeout") assert.equal(list.at(-2)?.detail, "timeout");
  });
test("parallel scheduler respects profile, run and shared limits across dependent work", async () => {
  const pool = new Scheduler(3, 2);
  let active = 0,
    peak = 0,
    single = 0;
  const profiles = ["a", "b"].map((id) => ({
    id,
    model: id,
    harness: id,
    concurrency: id === "a" ? 1 : 3,
    capabilities: [],
  }));
  await Promise.all(
    Array.from({ length: 32 }, async (_, i) => {
      let count = 0;
      const done = new Set<string>();
      const steps = Array.from({ length: 8 }, (_, n) => ({
        ...step,
        stepId: String(n),
        workspaceScope: [`target-${i}-${n}`],
        expectedArtifacts: [`target-${i}-${n}`],
        executorProfileId: n % 2 ? "a" : "b",
        dependsOn: n > 3 ? [String(n - 4)] : [],
      }));
      assert(
        await pool.run(
          String(i),
          steps,
          profiles,
          new AbortController(),
          async (s) => {
            assert(s.dependsOn.every((d) => done.has(d)));
            assert(++count <= 2);
            if (s.executorProfileId === "a") assert.equal(++single, 1);
            peak = Math.max(peak, ++active);
            await wait(5);
            done.add(s.stepId);
            active--;
            count--;
            if (s.executorProfileId === "a") single--;
          },
        ),
      );
    }),
  );
  assert.equal(peak, 3);
});
test("model output and HTTPS boundary reject unsafe scope and incomplete responses", async () => {
  assert.throws(() =>
    decodeOutput({ ...output, files: [{ path: "other", text: "x" }] }, step),
  );
  assert.throws(() =>
    decodeOutput({ ...output, summary: "token: sample" }, step),
  );
  const signal = new AbortController().signal;
  for (const finish_reason of ["stop", "length"]) {
    const harness = textHarness(
      deepSeek("fixture", "deepseek-v4-pro", async (url, opts) => {
        assert.equal(url, "https://api.deepseek.com/chat/completions");
        assert.equal(opts?.redirect, "error");
        return new Response(
          JSON.stringify({
            choices: [
              { finish_reason, message: { content: JSON.stringify(output) } },
            ],
          }),
        );
      }),
    );
    const result = harness.execute({ step, files: [] }, signal);
    if (finish_reason === "stop") assert.deepEqual(await result, output);
    else await assert.rejects(result);
  }
});
test("file broker rejects hardlinks, symlinks, traversal and duplicate writes", (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "corax-files-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const files = new ApprovedFiles(root);
  files.create("a", "original");
  fixtureLink(join(root, "a"), join(root, "b"));
  assert.throws(() => files.read("b"));
  linkSync(join(root, "a"), join(root, "c"));
  assert.throws(() => files.read("a"));
  assert.throws(() => files.create("../a", "bad"));
  assert.throws(() => files.create("a", "bad"));
  assert.equal(readFileSync(join(root, "a"), "utf8"), "original");
});
