import assert from "node:assert/strict";
import test from "node:test";
import {
  isCoraxEvent,
  isRunFact,
  isSteerCommand,
  isSteeringReceipt,
  steerableStep,
  type SteerCommand,
} from "@corax/protocol";
import { candidate } from "../src/codex/candidate.js";
import { CodexAppServer } from "../src/codex/app-server.js";
import { fitPublicHistory } from "../src/context/workflow-history.js";
import type { Steer } from "../src/harness/worker.js";
import { setup, read, write, verify } from "./fixtures/executor-choice.js";
import { sendCommand, waitForMessage } from "./fixtures/runner-server.js";
const target = {
  runId: "run",
  stepId: "read",
  attempt: 1,
  hash: "a".repeat(64),
  revisionId: "rev",
  nativeThread: "worker",
  nativeTurn: "turn",
};
const cmd: SteerCommand = {
  ...target,
  type: "attempt.steer",
  sessionId: "s",
  text: "ONLY_THIS_WORKER",
};
test("strict steering target and receipt cannot carry authority or an extra payload", () => {
  assert(isSteerCommand(cmd));
  for (const invalid of [
    { text: " " },
    { text: "a".repeat(513) },
    { text: "a\nb" },
    { attempt: 5 },
    { nativeTurn: "wrong turn" },
    { files: [] },
    { type: "attempt.retry" },
    { nativeThread: undefined },
  ])
    assert(!isSteerCommand({ ...cmd, ...invalid }));
  assert(isSteeringReceipt({ ...target, status: "accepted" }));
  assert(!isSteeringReceipt({ ...target, status: "accepted", text: "secret" }));
  assert(!isSteeringReceipt({ ...target, status: "executed" }));
  for (const step of [
    write,
    verify,
    { ...read, executorProfileId: "main" },
    { ...read, executorProfileId: "custom" },
    { ...read, expectedArtifacts: ["a"] },
  ])
    assert(!steerableStep(step));
  const fact = {
    ...target,
    state: "bound",
    index: 2,
    identity: "0.177.4",
    harness: "codex",
    model: "model",
    steer: true,
  };
  assert(isRunFact(fact));
  for (const x of [
    { state: "dispatch" },
    { harness: "api" },
    { identity: "unknown" },
    { steer: false },
  ])
    assert(!isRunFact({ ...fact, ...x }));
});
test("early final answer closes steering before even the first control request", async () => {
  const server = new CodexAppServer({ cwd: process.cwd(), env: {} });
  server.startTurn = async () => ({ id: "turn", raw: {} });
  let steer: Steer | undefined;
  const result = candidate(
    server,
    "worker",
    "model",
    "step",
    AbortSignal.timeout(1500),
    (_, s) => {
      steer = s;
    },
    async () => assert.fail("sent after answer"),
  );
  server.emit("notification", {
    method: "item/completed",
    params: {
      threadId: "worker",
      turnId: "turn",
      item: { type: "agentMessage", text: "done" },
    },
  });
  await Promise.resolve();
  assert(steer);
  assert.equal(
    await steer("late", () => assert.fail("late intent")),
    "refused",
  );
  server.emit("notification", {
    method: "turn/completed",
    params: { threadId: "worker", turn: { id: "turn", status: "completed" } },
  });
  assert.equal(await result, "done");
  assert.equal(server.listenerCount("notification"), 0);
});
for (const outcome of [
  "accepted",
  "refused",
  "unknown",
  "late",
  "stop",
] as const)
  test(
    "Runner targets one read-only attempt, replay and feedback: " + outcome,
    { skip: process.platform !== "darwin" },
    async (t) => {
      const { f, store, propose, sessionId, port } = await setup(
        t,
        false,
        "codex:" + "ab".repeat(16),
      );
      let finish!: () => void, reply!: () => void;
      const done = new Promise<void>((resolve) => {
        finish = resolve;
      });
      const ack = new Promise<void>((resolve) => {
        reply = resolve;
      });
      let calls = 0;
      const events = () => store.listEvents(sessionId, 0).events;
      const wait = (type: string) =>
        waitForMessage(
          f.socket,
          (m) => isCoraxEvent(m.event) && m.event.type === type,
        );
      port.generateCandidate = async (_p, _m, _signal, bound) => {
        bound?.(
          { nativeThread: "worker", nativeTurn: "turn" },
          async (text, before) => {
            before();
            calls++;
            assert.equal(events().at(-1)?.payload.status, "pending");
            assert(text.includes(cmd.text));
            await ack;
            if (outcome === "unknown") throw Error("transport");
            return outcome === "late" || outcome === "stop"
              ? "accepted"
              : outcome;
          },
        );
        await done;
        return JSON.stringify({ summary: "checked", files: [] });
      };
      const plan = await propose("@codex check", [read]);
      assert(plan);
      const scope = { sessionId, revisionId: plan.revisionId, hash: plan.hash };
      assert(
        (
          await sendCommand(f, "approve", {
            type: "plan.review",
            decision: "approved",
            ...scope,
          })
        ).ok,
      );
      try {
        assert(
          (await sendCommand(f, "start", { type: "run.start", ...scope })).ok,
        );
        const bound = events().find(
          (e) => e.type === "run.fact" && e.payload.state === "bound",
        )?.payload;
        assert(isRunFact(bound) && bound.steer);
        const request = { ...cmd, ...scope, runId: bound.runId };
        let seq = 0;
        for (const override of [
          { nativeTurn: "other" },
          { nativeThread: "other" },
          { attempt: 2 },
          { runId: "other" },
          { stepId: "other" },
          { hash: "1".repeat(64) },
          { revisionId: "other" },
          { text: "token=hidden" },
        ])
          assert.equal(
            (await sendCommand(f, "bad" + seq++, { ...request, ...override }))
              .error?.code,
            "steer_refused",
          );
        assert.equal(calls, 0);
        const pending = wait("attempt.steering");
        const response = sendCommand(f, "steer", request);
        await pending;
        assert.equal(
          (await sendCommand(f, "another", request)).error?.code,
          "steer_refused",
        );
        const graph = wait("workflow.graph");
        if (outcome === "stop") {
          assert(
            (
              await sendCommand(f, "cancel", {
                ...scope,
                runId: bound.runId,
                type: "attempt.stop",
                stepId: "read",
                attempt: 1,
              })
            ).ok,
          );
        }
        if (outcome === "late" || outcome === "stop") {
          finish();
          await graph;
        }
        reply();
        const result = await response;
        assert.equal(result.ok, outcome === "accepted");
        if (outcome !== "late" && outcome !== "stop") {
          finish();
          await graph;
        }
        assert.equal(calls, 1);
        assert.equal((await sendCommand(f, "steer", request)).ok, result.ok);
        assert(!(await sendCommand(f, "stale", request)).ok);
        const history = events();
        const expected =
          outcome === "late" || outcome === "stop" ? "unknown" : outcome;
        assert.deepEqual(
          history
            .filter((e) => e.type === "attempt.steering")
            .map((e) => e.payload.status),
          outcome === "late" || outcome === "stop"
            ? ["pending"]
            : ["pending", outcome],
        );
        assert(!JSON.stringify(history).includes(cmd.text));
        const context = fitPublicHistory(
          { throughSeq: 0, truncated: false, rounds: [] },
          store,
          history.find((e) => e.type === "workflow.graph"),
        );
        assert(
          context.content.includes(JSON.stringify({ 1: expected })) &&
            !context.content.includes(cmd.text) &&
            !context.content.includes("worker"),
        );
        assert.equal(
          store.workflow(sessionId, bound.runId).status,
          outcome === "stop" ? "failed" : "completed",
        );
      } finally {
        finish();
        reply();
      }
    },
  );
