import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { isCoraxEvent, isRunFact } from "@corax/protocol";
import { sendCommand, waitForMessage } from "./fixtures/runner-server.js";
import { setup, write } from "./fixtures/executor-choice.js";

test("a rejected switch leaves the approved planner and distinct worker intact", async (t) => {
  const { f, port, sessionId, propose, calls, run } = await setup(t);
  port.threadModel = () => "default";
  const revision = await propose("@executor create", [write], "chosen");
  assert.equal(revision?.author, "default");
  assert.equal(revision.executors?.[0].model, "chosen");
  f.codex.failStartTurn = "rpc_reject";
  const attempt = await sendCommand(f, "switch", {
    type: "turn.send",
    sessionId,
    text: "continue",
    selection: { id: "chosen" },
  });
  assert.equal(attempt.error?.code, "turn_rejected");
  await run();
  assert.deepEqual(calls, ["chosen:write"]);
});

for (const identity of ["instance", "model", "missing"] as const)
  for (const who of ["main", "independent"])
    for (const when of ["review", "start", "result"])
      test(
        who +
          " " +
          identity +
          " changes before " +
          when +
          ": never write or retry",
        async (t) => {
          const { f, port, sessionId, propose, calls, store } = await setup(t);
          let accepted: string | undefined = "default";
          port.threadModel = () => accepted;
          const r = await propose(
            who === "main" ? "/corax orchestrate create" : "@codex create",
            [{ ...write, retryPolicy: { maxRetries: 2 } }],
          );
          assert(r);
          const scope = { sessionId, revisionId: r.revisionId, hash: r.hash };
          const change = () => {
            if (identity !== "instance") {
              accepted = identity === "model" ? "chosen" : undefined;
              return;
            }
            Object.defineProperty(port, "providerInstanceId", {
              value: "codex:other",
            });
          };
          if (when === "review") change();
          const approve = await sendCommand(f, "review", {
            ...scope,
            type: "plan.review",
            decision: "approved",
          });
          if (when === "review")
            assert.equal(approve.error?.code, "stale_review");
          else assert(approve.ok);
          if (when === "start") change();
          if (when === "result") {
            const done = waitForMessage(
              f.socket,
              (m) => isCoraxEvent(m.event) && m.event.type === "workflow.graph",
            );
            const main = port.generateInThread!,
              independent = port.generateCandidate!;
            port.generateInThread = async (...args) => {
              const value = await main(...args);
              change();
              return value;
            };
            port.generateCandidate = async (...args) => {
              const value = await independent(...args);
              change();
              return value;
            };
            assert(
              (await sendCommand(f, "start", { ...scope, type: "run.start" }))
                .ok,
            );
            await done;
            const facts = store
              .listEvents(sessionId, 0)
              .events.filter((e) => e.type === "run.fact")
              .map((e) => e.payload)
              .filter(isRunFact);
            assert.deepEqual(readdirSync(f.workspace), [".corax"]);
            assert.equal(facts.at(-1)?.state, "failed");
            assert(
              !facts.some((e) =>
                ["intent", "created", "retry"].includes(e.state),
              ),
            );
            assert.deepEqual(calls, [
              who === "main" ? "main:write" : "default:write",
            ]);
          } else {
            assert.equal(
              (await sendCommand(f, "start", { ...scope, type: "run.start" }))
                .error?.code,
              "run_refused",
            );
            assert(!store.hasRun(sessionId, r.revisionId));
            assert.deepEqual(calls, []);
          }
          assert.deepEqual(readdirSync(f.workspace), [".corax"]);
        },
      );
