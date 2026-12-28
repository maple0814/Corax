import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  defaultPolicy,
  isCoraxEvent,
  isRunFact,
  isWorkflowGraph,
  type CoraxEvent,
} from "@corax/protocol";
import { fileDigest } from "../src/persistence/backup.js";
import { read, setup } from "./fixtures/executor-choice.js";
import { sendCommand, waitForMessage } from "./fixtures/runner-server.js";

test("two delegated attempts and a concurrent native turn keep separate evidence through retry and backup", async (t) => {
  const { f, store, sessionId, threadId, propose, port } = await setup(
    t,
    false,
  );
  assert(
    (
      await sendCommand(f, "manual", {
        type: "policy.set",
        policy: {
          ...defaultPolicy,
          mode: "manual",
          parallel: 2,
          report: "manual",
          participation: "coordinate",
        },
      })
    ).ok,
  );
  const other = await sendCommand(f, "native", { type: "session.create" });
  assert(
    other.sessionId &&
      other.threadId &&
      other.threadId !== threadId &&
      other.sessionId !== sessionId,
  );
  const native = other.sessionId;
  const events = (id: string) => store.listEvents(id, 0).events;
  const wait = (predicate: (e: CoraxEvent) => boolean) =>
    waitForMessage(
      f.socket,
      (m) => isCoraxEvent(m.event) && predicate(m.event),
    );
  const calls: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const signals = new Map<string, AbortSignal>();
  port.generateCandidate = async (prompt, _model, signal, bound) => {
    const step = prompt.includes('"stepId":"guard"') ? "guard" : "notify";
    const key = step + (1 + calls.filter((c) => c.startsWith(step)).length);
    calls.push(key);
    signals.set(key, signal);
    bound?.({ nativeThread: key, nativeTurn: "worker-turn" });
    if (key === "guard1")
      await new Promise<void>((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      });
    else await gate;
    return JSON.stringify({ summary: "checked", files: [] });
  };
  const plan = await propose(
    "/corax orchestrate check payment callback",
    ["guard", "notify"].map((stepId) => ({
      ...read,
      stepId,
      retryPolicy: { maxRetries: 1 },
    })),
  );
  assert(plan);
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
  assert.equal(calls.length, 0);
  const bound = (name: string) =>
    wait(
      (e) =>
        e.sessionId === sessionId &&
        e.type === "run.fact" &&
        e.payload.state === "bound" &&
        e.payload.nativeThread === name,
    );
  const started = Promise.all([bound("guard1"), bound("notify1")]);
  try {
    assert((await sendCommand(f, "start", { ...scope, type: "run.start" })).ok);
    await started;
    const first = events(sessionId).filter(
      (e) => e.type === "run.fact" && e.payload.state === "bound",
    );
    assert.equal(first.length, 2);
    const runId = first[0].payload.runId;
    assert(typeof runId === "string");
    assert.equal(
      (
        await sendCommand(f, "busy", {
          type: "turn.send",
          sessionId,
          text: "do not send",
          messageId: "blocked",
        })
      ).error?.code,
      "run_active",
    );
    const attempt = { ...scope, runId, stepId: "guard", attempt: 1 };
    assert.equal(
      (
        await sendCommand(f, "foreign", {
          ...attempt,
          type: "attempt.stop",
          sessionId: native,
        })
      ).ok,
      false,
    );
    assert(!signals.get("guard1")?.aborted && !signals.get("notify1")?.aborted);
    const turn = await sendCommand(f, "ordinary", {
      type: "turn.send",
      sessionId: native,
      text: "Check callback",
      messageId: "ordinary",
    });
    assert(turn.turnId, turn.error?.code);
    const target = { threadId: other.threadId, turnId: turn.turnId };
    const item = {
      id: "guard",
      type: "commandExecution",
      command: "node --test payment.test.mjs",
    };
    f.codex.emitNotification("item/started", {
      ...target,
      item: { ...item, status: "inProgress" },
    });
    const rebound = bound("guard2");
    assert(
      (await sendCommand(f, "retry", { ...attempt, type: "attempt.retry" })).ok,
    );
    await rebound;
    assert(
      signals.get("guard1")?.aborted &&
        !signals.get("notify1")?.aborted &&
        !signals.get("guard2")?.aborted,
    );
    const done = wait(
      (e) => e.sessionId === native && e.type === "turn.completed",
    );
    f.codex.emitNotification("item/completed", {
      ...target,
      item: { ...item, status: "completed", exitCode: 0 },
    });
    f.codex.emitNotification("turn/completed", {
      threadId: other.threadId,
      turn: { id: turn.turnId, status: "completed" },
    });
    await done;
    assert(
      !events(sessionId).some(
        (e) => e.type === "workflow.graph" || e.payload.state === "succeeded",
      ),
    );
    const graph = wait(
      (e) => e.sessionId === sessionId && e.type === "workflow.graph",
    );
    release();
    await graph;
    const a = events(sessionId),
      b = events(native);
    assert(
      a.every(
        (e) =>
          e.threadId === threadId &&
          e.sessionId === sessionId &&
          e.type !== "activity.updated",
      ),
    );
    assert(
      b.every(
        (e) =>
          e.threadId === other.threadId &&
          e.sessionId === native &&
          !/^(plan|workflow|run)\./.test(e.type),
      ),
    );
    const commands = b.filter((e) => e.type === "activity.updated");
    assert.equal(commands.length, 2);
    assert(
      commands.every((e) => e.turnId === turn.turnId && e.itemId === item.id),
    );
    assert.equal(commands[1].payload.exitCode, 0);
    const start = b.find((e) => e.type === "turn.started")!,
      end = b.find((e) => e.type === "turn.completed")!;
    const replacement = a.find(
      (e) => e.type === "run.fact" && e.payload.nativeThread === "guard2",
    )!;
    const success = a.find(
      (e) => e.type === "run.fact" && e.payload.state === "succeeded",
    )!;
    assert(
      first[1].seq < start.seq &&
        start.seq < commands[0].seq &&
        commands[0].seq < replacement.seq &&
        replacement.seq < commands[1].seq &&
        commands[1].seq < end.seq &&
        end.seq < success.seq,
    );
    const facts = a
      .filter((e) => e.type === "run.fact")
      .map((e) => e.payload)
      .filter(isRunFact);
    assert(facts.every((x, i) => x.index === i + 1 && x.runId === runId));
    const saved = store.workflow(sessionId, runId);
    assert(isWorkflowGraph(saved));
    assert.equal(saved.status, "completed");
    assert.equal(saved.nodes.length, 2);
    assert.deepEqual(saved.commands, []);
    assert.deepEqual(saved.tests, []);
    for (const node of saved.nodes) {
      const proof = facts[node.evidence - 1];
      assert.equal(proof.stepId, node.stepId);
      assert.equal(proof.state, "succeeded");
      assert.equal(proof.attempt, node.stepId === "guard" ? 2 : 1);
    }
    assert.deepEqual(calls.slice().sort(), ["guard1", "guard2", "notify1"]);
    assert.equal(f.codex.turnStarts, 2);
    assert.equal(f.codex.interruptCalls, 0);
    assert.deepEqual(readdirSync(f.workspace), [".corax"]);
    const name = store.backup();
    const path = join(dirname(store.path), name);
    const receipt = JSON.parse(readFileSync(path + ".json", "utf8"));
    assert.equal(receipt.locator, name);
    assert.equal(receipt.sha256, fileDigest(path));
    const copy = new DatabaseSync(path, { readOnly: true });
    try {
      const rows = copy
        .prepare(
          "SELECT seq,session_id,thread_id,turn_id,type,payload_json FROM event ORDER BY seq",
        )
        .all();
      assert.deepEqual(
        rows.map((r) => [
          r.seq,
          r.session_id,
          r.thread_id,
          r.turn_id,
          r.type,
          JSON.parse(String(r.payload_json)),
        ]),
        [...a, ...b]
          .sort((x, y) => x.seq - y.seq)
          .map((e) => [
            e.seq,
            e.sessionId,
            e.threadId,
            e.turnId ?? null,
            e.type,
            e.payload,
          ]),
      );
      t.diagnostic(
        "workflow=" +
          a.length +
          " native=" +
          b.length +
          " facts=" +
          facts.length +
          " overlap=" +
          [first[1], start, commands[0], replacement, commands[1], end, success]
            .map((e) => e.seq)
            .join("/"),
      );
    } finally {
      copy.close();
    }
    assert.equal(fileDigest(path), receipt.sha256);
  } finally {
    release();
  }
});
